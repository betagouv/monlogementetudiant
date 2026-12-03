import { and, eq, inArray, type SQL } from 'drizzle-orm'
import { EReminderType } from '~/enums/reminder-email'
import { db } from '~/server/db'
import { accommodationAddresses } from '~/server/db/schema/accommodation-addresses'
import { accommodations } from '~/server/db/schema/accommodations'
import { cities } from '~/server/db/schema/cities'
import { owners } from '~/server/db/schema/owners'
import { env } from '~/server/env'
import { recordReminderEmail } from '~/server/reminders/record-reminder-email'
import { type SendAvailabilityRecapEmail, sendAvailabilityMonthlyRecapEmail, sendAvailabilityResetDoneEmail } from '~/server/services/brevo'
import { tryConsumeEmailSend } from '~/server/services/email-send-limit'
import { maskEmail } from '~/utils/mask-email'
import { createAvailabilityConfirmToken } from './availability-confirm-token'
import { loadAvailabilitySummaries, mainAddressJoin, withAvailabilityCondition } from './availability-confirmation'
import { inactivityRecipients, loadMembers } from './inactivity-suspension'

export const AVAILABILITY_CONFIRM_URL = `${env.BASE_URL}/api/disponibilites/confirmer`
const RESIDENCES_URL = `${env.BASE_URL}/bailleur/residences`

export type RecapResidence = Awaited<ReturnType<typeof loadRecapResidences>>[number]

/**
 * Résidences avec ce que montre l'e-mail : ville, total disponible, dernière mise à jour. Seulement celles
 * qui ont des disponibilités renseignées, sauf `includeUnset`.
 */
export async function loadRecapResidences(conditions: SQL | undefined, { includeUnset = false } = {}) {
  const residences = await db
    .select({
      id: accommodations.id,
      name: accommodations.name,
      slug: accommodations.slug,
      city: cities.name,
      ownerId: owners.id,
      ownerName: owners.name,
    })
    .from(accommodations)
    .innerJoin(owners, eq(owners.id, accommodations.ownerId))
    .leftJoin(accommodationAddresses, mainAddressJoin)
    .leftJoin(cities, eq(cities.id, accommodationAddresses.cityId))
    .where(and(includeUnset ? undefined : withAvailabilityCondition, conditions))
    .orderBy(accommodations.name)

  const summaries = await loadAvailabilitySummaries(
    residences.map((r) => r.id),
    { includeUnset: true },
  )
  return residences.map((residence) => {
    const typologies = summaries.get(residence.id)?.typologies ?? []
    return {
      ...residence,
      nbAvailable: summaries.get(residence.id)?.nbAvailable ?? 0,
      lastUpdatedAt: summaries.get(residence.id)?.lastUpdatedAt ?? null,
      unset: typologies.every((t) => t.nbAvailable === null),
      incomplete: typologies.length === 0 || typologies.some((t) => t.nbAvailable === null),
    }
  })
}

export const recapResidencesByIds = (ids: number[], options: { includeUnset?: boolean } = {}) =>
  ids.length === 0 ? Promise.resolve([]) : loadRecapResidences(inArray(accommodations.id, ids), options)

type RecapRecipient = { email: string; firstname: string; userId: string; ownerId: number; ownerName: string }

/** Administrateurs du bailleur et gestionnaires `manage_residences` qui ont la résidence dans leur périmètre. */
async function groupByRecipient<R extends { ownerId: number; ownerName: string; id: number }>(residences: R[]) {
  const members = await loadMembers([...new Set(residences.map((r) => r.ownerId))])
  const byRecipient = new Map<string, { recipient: RecapRecipient; residences: R[] }>()
  for (const residence of residences) {
    for (const member of inactivityRecipients(members, residence, 'stale_availability')) {
      const entry = byRecipient.get(member.id) ?? {
        recipient: {
          email: member.email,
          firstname: member.firstname,
          userId: member.id,
          ownerId: member.ownerId,
          ownerName: residence.ownerName,
        },
        residences: [],
      }
      entry.residences.push(residence)
      byRecipient.set(member.id, entry)
    }
  }
  return [...byRecipient.values()]
}

/** Résidences adressées à au moins un destinataire, et celles dont un e-mail est bien parti. */
export type TRecapDelivery = { addressed: Set<number>; delivered: Set<number> }

async function sendToEach<R extends { id: number }>(
  groups: { recipient: RecapRecipient; residences: R[] }[],
  type: EReminderType,
  send: (group: { recipient: RecapRecipient; residences: R[] }) => Promise<string | null>,
  failures: string[],
  delivery?: TRecapDelivery,
) {
  let sent = 0
  for (const group of groups) {
    for (const residence of group.residences) delivery?.addressed.add(residence.id)
    try {
      const messageId = await send(group)
      sent++
      for (const residence of group.residences) delivery?.delivered.add(residence.id)
      if (messageId) {
        await recordReminderEmail({
          messageId,
          type,
          userId: group.recipient.userId,
          ownerId: group.recipient.ownerId,
          recipientEmail: group.recipient.email,
          sentAt: new Date(),
          items: group.residences.map((residence) => ({ accommodationId: residence.id, reason: 'stale_availability' })),
        })
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      failures.push(`e-mail ${maskEmail(group.recipient.email)} : ${message}`)
    }
  }
  return sent
}

type SendRecapOptions = {
  type: EReminderType.AVAILABILITY_MONTHLY_RECAP | EReminderType.AVAILABILITY_RESET_WARNING
  residences: RecapResidence[]
  send: SendAvailabilityRecapEmail
  /** L'alerte ne porte que sur les résidences en alerte : son lien ne confirme qu'elles. */
  onlyWarned: boolean
  issuedAt: Date
  deadline?: Date
  force: boolean
  failures: string[]
  delivery?: TRecapDelivery
}

/** Un e-mail par destinataire, chacun avec son propre lien « Rien n'a changé ». */
export async function sendAvailabilityRecapEmails({
  type,
  residences,
  send,
  onlyWarned,
  issuedAt,
  deadline,
  force,
  failures,
  delivery,
}: SendRecapOptions) {
  return sendToEach(
    await groupByRecipient(residences),
    type,
    recapSender({ send, onlyWarned, issuedAt, deadline, force }),
    failures,
    delivery,
  )
}

const recapSender =
  ({ send, onlyWarned, issuedAt, deadline, force }: Pick<SendRecapOptions, 'send' | 'onlyWarned' | 'issuedAt' | 'deadline' | 'force'>) =>
  ({ recipient, residences }: { recipient: RecapRecipient; residences: RecapResidence[] }) => {
    const token = createAvailabilityConfirmToken({ userId: recipient.userId, ownerId: recipient.ownerId, onlyWarned }, issuedAt)
    return send(
      recipient.email,
      {
        firstname: recipient.firstname,
        ownerName: recipient.ownerName,
        residences,
        confirmUrl: `${AVAILABILITY_CONFIRM_URL}?jeton=${encodeURIComponent(token)}`,
        updateUrl: RESIDENCES_URL,
        deadline,
      },
      { force },
    )
  }

/**
 * Renvoie un récap, avec un lien « Rien n'a changé » neuf, au gestionnaire désigné par un lien expiré
 * ou devenu invalide. Il part à l'adresse de son compte, et seulement s'il reçoit encore les récaps de
 * ce bailleur. Plafonné par adresse et par IP.
 */
export async function resendAvailabilityRecap(
  { userId, ownerId }: { userId: string; ownerId: number },
  ipHash: string | null,
): Promise<boolean> {
  const residences = await loadRecapResidences(eq(owners.id, ownerId))
  const group = (await groupByRecipient(residences)).find(({ recipient }) => recipient.userId === userId)
  if (!group) return false
  if (!(await tryConsumeEmailSend('availability-link-resend', group.recipient.email, ipHash))) return false

  const failures: string[] = []
  const sent = await sendToEach(
    [group],
    EReminderType.AVAILABILITY_MONTHLY_RECAP,
    // Demandé par le destinataire lui-même : parti aussi hors production (adresse alors redirigée).
    recapSender({ send: sendAvailabilityMonthlyRecapEmail, onlyWarned: false, issuedAt: new Date(), force: true }),
    failures,
  )
  if (failures.length > 0) console.error(`Renvoi du récap de disponibilités échoué : ${failures.join(' ; ')}`)
  return sent > 0
}

/** Disponibilités repassées en « non communiquée » : un e-mail par destinataire avec ses résidences. */
export async function sendAvailabilityResetDoneEmails({
  residences,
  force,
  failures,
}: {
  residences: { id: number; name: string; city: string | null; ownerId: number; ownerName: string }[]
  force: boolean
  failures: string[]
}) {
  return sendToEach(
    await groupByRecipient(residences),
    EReminderType.AVAILABILITY_RESET_DONE,
    ({ recipient, residences: recipientResidences }) =>
      sendAvailabilityResetDoneEmail(
        recipient.email,
        { firstname: recipient.firstname, ownerName: recipient.ownerName, residences: recipientResidences, updateUrl: RESIDENCES_URL },
        { force },
      ),
    failures,
  )
}

type MonthlyRecapOptions = { dryRun?: boolean; verbose?: boolean; now?: Date; ownerSlug?: string; sendOutsideProduction?: boolean }

export type MonthlyRecapResult = { residences: number; emails: number; failures: string[] }

/** Récap mensuel : toutes les résidences à disponibilités renseignées des bailleurs qui les saisissent à la main. */
export async function runAvailabilityMonthlyRecap(options: MonthlyRecapOptions = {}): Promise<MonthlyRecapResult> {
  const residences = await loadRecapResidences(
    and(eq(owners.availabilityImported, false), options.ownerSlug ? eq(owners.slug, options.ownerSlug) : undefined),
  )
  const result: MonthlyRecapResult = { residences: residences.length, emails: 0, failures: [] }

  if (options.verbose) {
    for (const residence of residences) {
      console.log(
        `  ${residence.name} (${residence.ownerName}) : ${residence.nbAvailable} dispo(s), dernière mise à jour ${residence.lastUpdatedAt?.toISOString() ?? 'jamais'}`,
      )
    }
  }
  if (options.dryRun) return result

  result.emails = await sendAvailabilityRecapEmails({
    type: EReminderType.AVAILABILITY_MONTHLY_RECAP,
    residences,
    send: sendAvailabilityMonthlyRecapEmail,
    onlyWarned: false,
    issuedAt: options.now ?? new Date(),
    force: options.sendOutsideProduction ?? false,
    failures: result.failures,
  })
  return result
}
