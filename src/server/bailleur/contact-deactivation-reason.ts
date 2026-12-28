import { and, eq } from 'drizzle-orm'
import { EContactDeactivationReason } from '~/enums/contact-deactivation-reason'
import {
  createContactDeactivationReasonToken,
  type TContactDeactivationGrant,
  verifyContactDeactivationReasonToken,
} from '~/server/bailleur/contact-deactivation-reason-token'
import { db } from '~/server/db'
import { ownerContactDeactivationReasons, owners, user } from '~/server/db/schema'
import { env } from '~/server/env'

export const CONTACT_DEACTIVATION_REASON_PATH = '/parcours-contact/desactivation'

export type TContactDeactivationReasonUrls = {
  noAvailabilityUrl: string
  tooManyRequestsUrl: string
  otherChannelUrl: string
}

export const buildContactDeactivationReasonUrls = (grant: TContactDeactivationGrant): TContactDeactivationReasonUrls => {
  const token = encodeURIComponent(createContactDeactivationReasonToken(grant))
  const url = (reason: EContactDeactivationReason) => `${env.BASE_URL}${CONTACT_DEACTIVATION_REASON_PATH}?jeton=${token}&reponse=${reason}`
  return {
    noAvailabilityUrl: url(EContactDeactivationReason.NO_AVAILABILITY),
    tooManyRequestsUrl: url(EContactDeactivationReason.TOO_MANY_REQUESTS),
    otherChannelUrl: url(EContactDeactivationReason.OTHER_CHANNEL),
  }
}

const respondentOf = (grant: TContactDeactivationGrant) =>
  and(
    eq(ownerContactDeactivationReasons.ownerId, grant.ownerId),
    eq(ownerContactDeactivationReasons.userId, grant.userId),
    eq(ownerContactDeactivationReasons.deactivatedAt, grant.deactivatedAt),
  )

async function findRespondent(grant: TContactDeactivationGrant) {
  const [row] = await db
    .select({ ownerName: owners.name })
    .from(user)
    .innerJoin(owners, eq(owners.id, user.ownerId))
    .where(and(eq(user.id, grant.userId), eq(owners.id, grant.ownerId)))
    .limit(1)
  return row ?? null
}

export async function findContactDeactivationReason(
  token: string,
): Promise<{ ownerName: string; reason: EContactDeactivationReason | null } | null> {
  const grant = verifyContactDeactivationReasonToken(token)
  if (!grant) return null

  const respondent = await findRespondent(grant)
  if (!respondent) return null

  const [answer] = await db
    .select({ reason: ownerContactDeactivationReasons.reason })
    .from(ownerContactDeactivationReasons)
    .where(respondentOf(grant))
    .limit(1)
  return { ownerName: respondent.ownerName, reason: answer?.reason ?? null }
}

export type TContactDeactivationReasonResult = 'saved' | 'invalid_token' | 'not_found'

export async function saveContactDeactivationReason(
  token: string,
  reason: EContactDeactivationReason,
): Promise<TContactDeactivationReasonResult> {
  const grant = verifyContactDeactivationReasonToken(token)
  if (!grant) return 'invalid_token'
  if (!(await findRespondent(grant))) return 'not_found'

  const answeredAt = new Date()
  await db
    .insert(ownerContactDeactivationReasons)
    .values({ ...grant, reason, answeredAt })
    .onConflictDoUpdate({
      target: [
        ownerContactDeactivationReasons.ownerId,
        ownerContactDeactivationReasons.userId,
        ownerContactDeactivationReasons.deactivatedAt,
      ],
      set: { reason, answeredAt },
    })
  return 'saved'
}
