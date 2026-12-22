import { and, asc, eq, isNotNull, isNull, lte } from 'drizzle-orm'
import { EContactStatus } from '~/enums/contact-status'
import { createClaimToken } from '~/server/contacts/claim-token'
import { db } from '~/server/db'
import { accommodationAddresses, accommodations, cities, contactRequests, owners } from '~/server/db/schema'
import { env } from '~/server/env'
import { sendContactOutcomeSurveyEmail } from '~/server/services/brevo'
import { maskEmail } from '~/utils/mask-email'
import { DAY_MS } from '~/utils/time'

export const OUTCOME_SURVEY_DELAY_DAYS = 7
export const OUTCOME_SURVEY_PATH = '/demande-de-contact/logement-obtenu'

export const buildOutcomeSurveyUrl = (contactRequestId: string) =>
  `${env.BASE_URL}${OUTCOME_SURVEY_PATH}?jeton=${encodeURIComponent(createClaimToken(contactRequestId, 'outcome'))}`

type OutcomeSurveysOptions = { dryRun?: boolean; verbose?: boolean; now?: Date; sendOutsideProduction?: boolean }

export type OutcomeSurveysResult = { sent: number; failures: string[] }

/**
 * Enquête d'attribution : demande à l'étudiant s'il a obtenu un logement, une fois, 7 jours après le
 * passage de sa demande en « Contacté » et tant qu'elle y est restée.
 */
export async function runOutcomeSurveys(options: OutcomeSurveysOptions = {}): Promise<OutcomeSurveysResult> {
  const now = options.now ?? new Date()
  const contactedBefore = new Date(now.getTime() - OUTCOME_SURVEY_DELAY_DAYS * DAY_MS)

  const requests = await db
    .select({
      id: contactRequests.id,
      email: contactRequests.email,
      residenceName: accommodations.name,
      cityName: cities.name,
      ownerName: owners.name,
    })
    .from(contactRequests)
    .innerJoin(accommodations, eq(accommodations.id, contactRequests.accommodationId))
    .leftJoin(
      accommodationAddresses,
      and(eq(accommodationAddresses.accommodationId, accommodations.id), eq(accommodationAddresses.isMain, true)),
    )
    .leftJoin(cities, eq(accommodationAddresses.cityId, cities.id))
    .leftJoin(owners, eq(accommodations.ownerId, owners.id))
    .where(
      and(
        eq(contactRequests.status, EContactStatus.CONTACTE),
        lte(contactRequests.contactedAt, contactedBefore),
        isNotNull(contactRequests.confirmedAt),
        isNotNull(contactRequests.email),
        isNull(contactRequests.anonymizedAt),
        isNull(contactRequests.outcomeSurveySentAt),
      ),
    )
    .orderBy(asc(contactRequests.contactedAt), asc(contactRequests.id))

  if (options.verbose || options.dryRun) {
    for (const request of requests) {
      console.log(`  ${maskEmail(request.email ?? '')} : ${request.residenceName}`)
    }
  }

  const result: OutcomeSurveysResult = { sent: 0, failures: [] }
  if (options.dryRun) return result

  for (const request of requests) {
    if (!request.email) continue
    try {
      await sendContactOutcomeSurveyEmail(
        request.email,
        {
          residenceName: request.residenceName,
          cityName: request.cityName ?? '',
          ownerName: request.ownerName ?? '',
          url: buildOutcomeSurveyUrl(request.id),
        },
        { force: options.sendOutsideProduction },
      )
      await db.update(contactRequests).set({ outcomeSurveySentAt: now }).where(eq(contactRequests.id, request.id))
      result.sent += 1
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      result.failures.push(`demande ${request.id} (${maskEmail(request.email)}) : ${message}`)
    }
  }

  return result
}
