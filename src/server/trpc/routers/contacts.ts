import * as Sentry from '@sentry/nextjs'
import { TRPCError } from '@trpc/server'
import { and, eq, gte, isNull, lt, sql } from 'drizzle-orm'
import { z } from 'zod'
import { APARTMENT_TYPES } from '~/enums/apartment-type'
import { EOwnerContactMode } from '~/enums/owner-contact-mode'
import { ZContactDeactivationReasonAnswer } from '~/schemas/contacts/deactivation-reason'
import { ZOutcomeSurveyAnswer } from '~/schemas/contacts/outcome-survey'
import { createZStudyYear, ZBirthDate, ZScholarshipStatus, ZStudyInstitution, ZWorkStudy } from '~/schemas/student-profile/student-profile'
import { acceptsContactRequests, isOpenToApplications } from '~/server/bailleur/applications-open'
import { saveContactDeactivationReason } from '~/server/bailleur/contact-deactivation-reason'
import { contactRetentionCutoff } from '~/server/candidatures/visibility'
import { createClaimToken } from '~/server/contacts/claim-token'
import { saveOutcomeSurveyAnswer } from '~/server/contacts/outcome-survey'
import { assertContactRequestRateLimit, hashIp } from '~/server/contacts/rate-limit'
import { buildContactConfirmationUrl } from '~/server/contacts/resend-confirmation'
import { db } from '~/server/db'
import { accommodations, contactRequests, owners, user } from '~/server/db/schema'
import { ensureFavorite } from '~/server/favorites/ensure-favorite'
import { sendContactRequestConfirmationEmail } from '~/server/services/brevo'
import { tryConsumeEmailSend } from '~/server/services/email-send-limit'
import { isOverMaxApplicantAge, MAX_APPLICANT_AGE } from '~/utils/applicant-age'
import { baseProcedure, createTRPCRouter, userProcedure } from '../init'

/** Lien de double opt-in envoyé au visiteur. */

/** Résout une résidence **publiée** par son slug (le slug reste l'identifiant public des URLs). */
const findAccommodationBySlug = async (slug: string) => {
  const [accommodation] = await db
    .select({
      id: accommodations.id,
      name: accommodations.name,
      ownerId: accommodations.ownerId,
      nbAvailableApartments: accommodations.nbAvailableApartments,
      acceptWaitingList: accommodations.acceptWaitingList,
      rejectsOverMaxAge: accommodations.rejectsOverMaxAge,
      acceptsApplications: accommodations.acceptsApplications,
      applicationsSuspendedAt: accommodations.applicationsSuspendedAt,
    })
    .from(accommodations)
    .where(and(eq(accommodations.slug, slug), eq(accommodations.published, true)))
    .limit(1)

  if (!accommodation) {
    throw new TRPCError({ code: 'NOT_FOUND', message: 'Accommodation not found' })
  }

  return accommodation
}

export const contactsRouter = createTRPCRouter({
  /** Le student courant a-t-il déjà laissé ses coordonnées sur cette résidence ? */
  myRequest: userProcedure.input(z.object({ accommodationSlug: z.string() })).query(async ({ ctx, input }) => {
    const accommodation = await findAccommodationBySlug(input.accommodationSlug)

    // Même fenêtre que côté gestionnaire : une demande sortie de rétention ne doit pas continuer à
    // bloquer le bouton de l'étudiant sur un « Coordonnées transmises » que plus personne ne voit.
    const request = await db.query.contactRequests.findFirst({
      where: and(
        eq(contactRequests.userId, ctx.session.user.id),
        eq(contactRequests.accommodationId, accommodation.id),
        gte(contactRequests.createdAt, contactRetentionCutoff()),
      ),
    })
    return request ?? null
  }),

  /** Laisser ses coordonnées (mode `contacts` du gestionnaire). */
  create: baseProcedure
    .input(
      z.object({
        accommodationSlug: z.string(),
        firstname: z.string().trim().min(1),
        lastname: z.string().trim().min(1),
        email: z
          .string()
          .trim()
          .email()
          .transform((email) => email.toLowerCase()),
        phone: z.string().trim().optional(),
        birthdate: ZBirthDate,
        scholarshipStatus: ZScholarshipStatus,
        isWorkStudy: ZWorkStudy,
        studyInstitution: ZStudyInstitution,
        studyYear: createZStudyYear(),
        apartmentType: z.enum(APARTMENT_TYPES).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      if (ctx.session?.user.role && ctx.session.user.role !== 'user') {
        throw new TRPCError({ code: 'FORBIDDEN', message: 'Student role required' })
      }

      const accommodation = await findAccommodationBySlug(input.accommodationSlug)

      const owner = accommodation.ownerId
        ? await db.query.owners.findFirst({ where: eq(owners.id, accommodation.ownerId), columns: { contactMode: true } })
        : null

      if (owner?.contactMode !== EOwnerContactMode.CONTACTS) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: "Ce gestionnaire n'accepte pas les demandes de contact" })
      }

      if (!isOpenToApplications(accommodation)) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: "Cette résidence n'accepte pas les demandes de contact" })
      }

      if (!acceptsContactRequests(accommodation)) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: "Cette résidence est complète et n'accepte pas de liste d'attente" })
      }

      if (accommodation.rejectsOverMaxAge && isOverMaxApplicantAge(input.birthdate)) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: `Cette résidence accueille uniquement les personnes de ${MAX_APPLICANT_AGE} ans maximum`,
        })
      }

      const ipHash = hashIp(ctx.clientIp)
      await assertContactRequestRateLimit(ipHash)

      const userId = ctx.session?.user.id ?? null
      // Connecté : seule l'adresse du compte fait foi, celle du formulaire est ignorée.
      const verifiedEmail = userId ? ctx.session!.user.email.trim().toLowerCase() : input.email

      const sameApplicant = userId
        ? eq(contactRequests.userId, userId)
        : and(isNull(contactRequests.userId), sql`lower(${contactRequests.email}) = ${verifiedEmail}`)

      const { request, resent } = await db.transaction(async (tx) => {
        // Une demande sortie de la fenêtre de rétention n'existe plus pour personne (le gestionnaire
        // ne la voit plus, le bouton de l'étudiant est réactivé), mais sa ligne anonymisée occupait
        // encore l'index unique : la nouvelle candidature était ignorée sans un mot. Le fait déjà
        // consolidé dans `application_fact` garde l'historique.
        await tx
          .delete(contactRequests)
          .where(
            and(
              eq(contactRequests.accommodationId, accommodation.id),
              sameApplicant,
              lt(contactRequests.createdAt, contactRetentionCutoff()),
            ),
          )

        const fields = {
          firstname: input.firstname,
          lastname: input.lastname,
          phone: input.phone || null,
          birthdate: input.birthdate,
          scholarshipStatus: input.scholarshipStatus,
          isWorkStudy: input.isWorkStudy,
          studyInstitution: input.studyInstitution,
          studyYear: input.studyYear,
          apartmentType: input.apartmentType ?? null,
          ipHash,
        }

        let resent = false
        let [inserted] = await tx
          .insert(contactRequests)
          .values({
            ...fields,
            userId,
            accommodationId: accommodation.id,
            email: verifiedEmail,
            // Étudiant connecté : Better Auth a déjà prouvé l'adresse, pas de double opt-in à demander.
            confirmedAt: userId ? new Date() : null,
          })
          .onConflictDoNothing()
          .returning()

        if (!inserted && !userId) {
          // Visiteur qui n'a pas encore confirmé sa première demande : elle n'a été transmise à
          // personne, on la remplace par la nouvelle saisie et on renvoie le lien de confirmation.
          ;[inserted] = await tx
            .update(contactRequests)
            .set({ ...fields, createdAt: new Date(), updatedAt: new Date() })
            .where(and(eq(contactRequests.accommodationId, accommodation.id), sameApplicant, isNull(contactRequests.confirmedAt)))
            .returning()
          resent = Boolean(inserted)
        }

        if (inserted && userId) {
          await tx
            .update(user)
            .set({
              isWorkStudy: sql`coalesce(${user.isWorkStudy}, ${input.isWorkStudy})`,
              studyInstitution: sql`coalesce(${user.studyInstitution}, ${input.studyInstitution})`,
              studyYear: sql`coalesce(${user.studyYear}, ${input.studyYear})`,
            })
            .where(eq(user.id, userId))
        }
        return { request: inserted, resent }
      })

      if (!request) return null
      // L'empreinte d'IP ne quitte jamais le serveur : c'est un HMAC sous AUTH_SECRET d'une valeur
      // que le client choisit (en-tête X-Forwarded-For), le lui renvoyer en ferait un oracle de signature.
      const { ipHash: _ipHash, ...publicRequest } = request

      if (request.userId) {
        // Candidater vaut suivi : la résidence rejoint les favoris, où la candidature est restituée.
        await ensureFavorite(request.userId, accommodation.id)
        return { ...publicRequest, claimToken: null }
      }

      // Visiteur : ses coordonnées ne partiront chez le gestionnaire qu'une fois l'adresse confirmée.
      // Un renvoi est plafonné par adresse et par IP : le formulaire ne doit pas servir à bombarder une boîte.
      const shouldSend = !resent || (await tryConsumeEmailSend('contact-confirmation-resend', request.email!, ipHash))
      if (!shouldSend) return { ...publicRequest, claimToken: createClaimToken(request.id) }

      try {
        await sendContactRequestConfirmationEmail(request.email!, {
          url: buildContactConfirmationUrl(request.id),
          accommodationName: accommodation.name,
        })
      } catch (error) {
        // Sans e-mail, une nouvelle demande resterait invisible pour toujours et l'index unique
        // (accommodation, email) empêcherait toute nouvelle tentative : on annule l'insertion. Un renvoi
        // en échec garde la demande, dont le premier lien reste valable.
        if (!resent) await db.delete(contactRequests).where(eq(contactRequests.id, request.id))
        Sentry.captureException(error, { tags: { step: 'sendContactRequestConfirmationEmail' } })
        throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: "L'e-mail de confirmation n'a pas pu être envoyé" })
      }

      // Le jeton préremplira le formulaire d'inscription depuis l'écran de succès.
      return { ...publicRequest, claimToken: createClaimToken(request.id) }
    }),

  answerOutcomeSurvey: baseProcedure.input(ZOutcomeSurveyAnswer).mutation(async ({ input }) => {
    const result = await saveOutcomeSurveyAnswer(input.token, input.housingObtained)
    if (result === 'invalid_token') throw new TRPCError({ code: 'BAD_REQUEST', message: "Ce lien n'est plus valide." })
    if (result === 'not_found') throw new TRPCError({ code: 'NOT_FOUND', message: 'Demande introuvable' })
    return { housingObtained: input.housingObtained }
  }),

  answerDeactivationReason: baseProcedure.input(ZContactDeactivationReasonAnswer).mutation(async ({ input }) => {
    const result = await saveContactDeactivationReason(input.token, input.reason)
    if (result === 'invalid_token') throw new TRPCError({ code: 'BAD_REQUEST', message: "Ce lien n'est plus valide." })
    if (result === 'not_found') throw new TRPCError({ code: 'NOT_FOUND', message: 'Compte introuvable' })
    return { reason: input.reason }
  }),
})
