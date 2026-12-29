import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { hashIp } from '~/server/contacts/rate-limit'
import { db } from '~/server/db'
import { accommodationAddresses } from '~/server/db/schema/accommodation-addresses'
import { accommodations } from '~/server/db/schema/accommodations'
import { cities } from '~/server/db/schema/cities'
import { isTrackingThrottled, logAccommodationView, logTrackingEvent, TRACKING_DEDUPE } from '~/server/services/tracking-event-logger'
import { getOrCreateTrackingSessionId } from '~/server/services/tracking-session'
import { baseProcedure, createTRPCRouter } from '../init'

/** Mutations de suivi publiques : au-delà du plafond horaire par IP, l'événement est ignoré sans erreur. */
const throttled = (clientIp: string | null) => isTrackingThrottled(hashIp(clientIp))

const logAccommodationClick = async (
  type: 'accommodation.consult_offer' | 'owner.landing_click' | 'accommodation.social_housing_click',
  slug: string,
  userId: string | undefined,
) => {
  const [accom] = await db
    .select({
      id: accommodations.id,
      ownerId: accommodations.ownerId,
      cityId: accommodationAddresses.cityId,
      departmentId: cities.departmentId,
    })
    .from(accommodations)
    .leftJoin(
      accommodationAddresses,
      and(eq(accommodationAddresses.accommodationId, accommodations.id), eq(accommodationAddresses.isMain, true)),
    )
    .leftJoin(cities, eq(cities.id, accommodationAddresses.cityId))
    .where(and(eq(accommodations.slug, slug), eq(accommodations.published, true)))
    .limit(1)
  if (!accom) return

  const sessionId = await getOrCreateTrackingSessionId()
  await logTrackingEvent({
    type,
    accommodationId: accom.id,
    ownerId: accom.ownerId ?? undefined,
    cityId: accom.cityId ?? undefined,
    departmentId: type === 'accommodation.social_housing_click' ? (accom.departmentId ?? undefined) : undefined,
    userId,
    sessionId,
    dedupeSeconds: TRACKING_DEDUPE.CONSULT_OFFER_SECONDS,
  })
}

export const trackingRouter = createTRPCRouter({
  logSearch: baseProcedure
    .input(
      z.object({
        type: z.enum(['city', 'department']),
        id: z.number().int().positive(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      if (await throttled(ctx.clientIp)) return
      const sessionId = await getOrCreateTrackingSessionId()
      await logTrackingEvent({
        type: input.type === 'city' ? 'search.city' : 'search.department',
        cityId: input.type === 'city' ? input.id : undefined,
        departmentId: input.type === 'department' ? input.id : undefined,
        userId: ctx.session?.user.id,
        sessionId,
        dedupeSeconds: TRACKING_DEDUPE.SEARCH_SECONDS,
      })
    }),

  logAccommodationView: baseProcedure
    .input(
      // Pas de `referer` : non exploité, et susceptible de contenir des données personnelles.
      z.object({
        accommodationId: z.number().int().positive(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      if (await throttled(ctx.clientIp)) return
      const sessionId = await getOrCreateTrackingSessionId()
      await logAccommodationView({
        accommodationId: input.accommodationId,
        userId: ctx.session?.user.id,
        sessionId,
      })
    }),

  logConsultOffer: baseProcedure.input(z.object({ accommodationSlug: z.string().min(1) })).mutation(async ({ ctx, input }) => {
    if (await throttled(ctx.clientIp)) return
    await logAccommodationClick('accommodation.consult_offer', input.accommodationSlug, ctx.session?.user.id)
  }),

  logOwnerLandingClick: baseProcedure.input(z.object({ accommodationSlug: z.string().min(1) })).mutation(async ({ ctx, input }) => {
    if (await throttled(ctx.clientIp)) return
    await logAccommodationClick('owner.landing_click', input.accommodationSlug, ctx.session?.user.id)
  }),

  logSocialHousingClick: baseProcedure.input(z.object({ accommodationSlug: z.string().min(1) })).mutation(async ({ ctx, input }) => {
    if (await throttled(ctx.clientIp)) return
    await logAccommodationClick('accommodation.social_housing_click', input.accommodationSlug, ctx.session?.user.id)
  }),
})
