import { and, eq, inArray, isNotNull, max, or, type SQL, sql } from 'drizzle-orm'
import { EReminderType } from '~/enums/reminder-email'
import { db } from '~/server/db'
import { accommodationTypologies } from '~/server/db/schema/accommodation-typologies'
import { accommodations } from '~/server/db/schema/accommodations'
import { owners } from '~/server/db/schema/owners'
import { recomputeAndPersistAggregates } from '~/server/lib/typologies'
import { logActivity } from '~/server/services/activity-logger'
import { sendAvailabilityResetWarningEmail } from '~/server/services/brevo'
import { DAY_MS } from '~/utils/time'
import {
  recapResidencesByIds,
  sendAvailabilityRecapEmails,
  sendAvailabilityResetDoneEmails,
  type TRecapDelivery,
} from './availability-recap'
import { type AvailabilityResetAction, availabilityClockStart, decideAvailabilityReset, SUSPENSION_NOTICE_DAYS } from './inactivity-rules'
import { inInactivityScope } from './inactivity-suspension'

type StaleAvailabilityResetOptions = {
  dryRun?: boolean
  verbose?: boolean
  now?: Date
  ownerSlug?: string
  sendOutsideProduction?: boolean
}

export type StaleAvailabilityResetResult = { warned: number; reset: number; expired: number; cleared: number; failures: string[] }

type Candidate = Awaited<ReturnType<typeof findCandidates>>[number]

/** Résidences hors import publiées, ou non publiées mais avec des disponibilités renseignées ou une alerte en cours. */
async function findCandidates(ownerSlug?: string) {
  const lastAvailabilityAt = db
    .select({ at: max(accommodationTypologies.availabilityUpdatedAt) })
    .from(accommodationTypologies)
    .where(eq(accommodationTypologies.accommodationId, accommodations.id))

  const withAvailability = db
    .select({ id: accommodationTypologies.id })
    .from(accommodationTypologies)
    .where(and(eq(accommodationTypologies.accommodationId, accommodations.id), isNotNull(accommodationTypologies.nbAvailable)))

  const conditions: Array<SQL | undefined> = [
    eq(owners.availabilityImported, false),
    or(eq(accommodations.published, true), sql`exists (${withAvailability})`, isNotNull(accommodations.staleAvailabilityWarnedAt)),
    ownerSlug ? eq(owners.slug, ownerSlug) : undefined,
  ]

  return db
    .select({
      id: accommodations.id,
      name: accommodations.name,
      slug: accommodations.slug,
      createdAt: accommodations.createdAt,
      acceptsApplications: accommodations.acceptsApplications,
      published: accommodations.published,
      suspendedAt: accommodations.applicationsSuspendedAt,
      suspensionReason: accommodations.applicationsSuspensionReason,
      warnedAt: accommodations.staleAvailabilityWarnedAt,
      reminderExpiredAt: accommodations.availabilityReminderExpiredAt,
      ownerId: owners.id,
      ownerName: owners.name,
      contactMode: owners.contactMode,
      availabilityTrackedSince: owners.availabilityTrackedSince,
      hasAvailability: sql<boolean>`exists (${withAvailability})`,
      lastAvailabilityAt: sql`(${lastAvailabilityAt})`.mapWith(accommodationTypologies.availabilityUpdatedAt),
    })
    .from(accommodations)
    .innerJoin(owners, eq(owners.id, accommodations.ownerId))
    .where(and(...conditions))
}

/** Une résidence suspendue pour une autre raison n'est plus alertée par le suivi des candidatures. */
const warnedByInactivityCheck = (residence: Candidate) =>
  inInactivityScope(residence) && (residence.suspendedAt === null || residence.suspensionReason === 'stale_availability')

const ACTIVITY_ACTIONS = {
  warn: 'accommodation.availability_reset_warned',
  reset: 'accommodation.availability_auto_reset',
  expire: 'accommodation.availability_reminder_expired',
} as const

const withoutAvailability = sql`not exists (select 1 from ${accommodationTypologies} where ${accommodationTypologies.accommodationId} = ${accommodations.id} and ${accommodationTypologies.nbAvailable} is not null)`

/** Renvoie `false` quand l'action n'a plus lieu d'être (disponibilités mises à jour entre-temps). */
async function applyAction(residence: Candidate, action: Exclude<AvailabilityResetAction, null>, now: Date): Promise<boolean> {
  if (action === 'warn' || action === 'clear') {
    await db
      .update(accommodations)
      .set({ staleAvailabilityWarnedAt: action === 'warn' ? now : null })
      .where(eq(accommodations.id, residence.id))
    if (action === 'clear') return true
  } else if (action === 'expire') {
    const [expired] = await db
      .update(accommodations)
      .set({ staleAvailabilityWarnedAt: null, availabilityReminderExpiredAt: now })
      .where(and(eq(accommodations.id, residence.id), withoutAvailability))
      .returning({ id: accommodations.id })
    if (!expired) return false
  } else {
    const reset = await db.transaction(async (tx) => {
      // Le plan vient d'une lecture faite au début du passage. Si le gestionnaire a saisi ses
      // disponibilités depuis (le matin même de l'échéance, typiquement), on ne les efface pas.
      // Les lignes sont verrouillées : une saisie concurrente attend la fin de cette transaction.
      const typologies = await tx
        .select({ availabilityUpdatedAt: accommodationTypologies.availabilityUpdatedAt })
        .from(accommodationTypologies)
        .where(eq(accommodationTypologies.accommodationId, residence.id))
        .for('update')
      const readAt = residence.lastAvailabilityAt?.getTime() ?? null
      const updatedSince = typologies.some(
        (t) => t.availabilityUpdatedAt !== null && (readAt === null || t.availabilityUpdatedAt.getTime() > readAt),
      )
      if (updatedSince) return false

      await tx
        .update(accommodationTypologies)
        .set({ nbAvailable: null, availabilityUpdatedAt: null, availabilityUpdatedBy: null })
        .where(eq(accommodationTypologies.accommodationId, residence.id))
      await recomputeAndPersistAggregates(tx, residence.id)
      await tx
        .update(accommodations)
        .set({ availabilityResetAt: now, availabilityReminderExpiredAt: now })
        .where(eq(accommodations.id, residence.id))
      // Hors suivi des candidatures, plus rien à alerter ; sinon l'alerte porte la suspension en cours.
      if (!warnedByInactivityCheck(residence)) {
        await tx.update(accommodations).set({ staleAvailabilityWarnedAt: null }).where(eq(accommodations.id, residence.id))
      }
      return true
    })
    if (!reset) return false
  }

  await logActivity({
    action: ACTIVITY_ACTIONS[action],
    entityType: 'accommodation',
    entityName: residence.name,
    ownerId: residence.ownerId,
    ownerName: residence.ownerName,
    metadata: { slug: residence.slug, lastAvailabilityAt: residence.lastAvailabilityAt },
  })
  return true
}

export async function runStaleAvailabilityReset(options: StaleAvailabilityResetOptions = {}): Promise<StaleAvailabilityResetResult> {
  const now = options.now ?? new Date()
  const plans = (await findCandidates(options.ownerSlug))
    .map((residence) => ({
      residence,
      action: decideAvailabilityReset(
        {
          hasAvailability: residence.hasAvailability,
          availabilitySince: availabilityClockStart({
            lastAvailabilityAt: residence.lastAvailabilityAt,
            createdAt: residence.createdAt,
            trackedSince: residence.availabilityTrackedSince,
            reminderExpiredAt: residence.reminderExpiredAt,
          }),
          warnedAt: residence.warnedAt,
          inInactivityScope: warnedByInactivityCheck(residence),
        },
        now,
      ),
    }))
    .flatMap(({ residence, action }) => (action ? [{ residence, action }] : []))

  const count = (action: AvailabilityResetAction) => plans.filter((p) => p.action === action).length
  const result: StaleAvailabilityResetResult = {
    warned: count('warn'),
    reset: count('reset'),
    expired: count('expire'),
    cleared: count('clear'),
    failures: [],
  }

  if (options.verbose) {
    for (const { residence, action } of plans) {
      console.log(
        `  ${residence.name} (${residence.ownerName}) : ${action}, dernière mise à jour ${residence.lastAvailabilityAt?.toISOString() ?? 'jamais'}`,
      )
    }
  }
  if (options.dryRun) return result

  const toNotifyReset = plans
    .filter(({ residence, action }) => action === 'reset' && !warnedByInactivityCheck(residence))
    .map((p) => p.residence)
  const resetNotices = await recapResidencesByIds(toNotifyReset.map((r) => r.id))

  const warned: Candidate[] = []
  const resetIds = new Set<number>()
  for (const { residence, action } of plans) {
    try {
      if (!(await applyAction(residence, action, now))) continue
      if (action === 'warn') warned.push(residence)
      if (action === 'reset') resetIds.add(residence.id)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      result.failures.push(`${residence.slug} : ${message}`)
    }
  }

  // L'alerte est posée avant l'envoi : le lien « Rien n'a changé » ne confirme que les résidences en
  // alerte. Si aucun destinataire ne l'a reçue, on la retire pour que le préavis ne coure pas sans
  // personne de prévenu ; le passage suivant la renverra.
  const delivery: TRecapDelivery = { addressed: new Set(), delivered: new Set() }
  await sendAvailabilityRecapEmails({
    type: EReminderType.AVAILABILITY_RESET_WARNING,
    residences: await recapResidencesByIds(
      warned.map((r) => r.id),
      { includeUnset: true },
    ),
    send: sendAvailabilityResetWarningEmail,
    onlyWarned: true,
    issuedAt: now,
    deadline: new Date(now.getTime() + SUSPENSION_NOTICE_DAYS * DAY_MS),
    force: options.sendOutsideProduction ?? false,
    failures: result.failures,
    delivery,
  })
  const undelivered = warned.filter((r) => delivery.addressed.has(r.id) && !delivery.delivered.has(r.id)).map((r) => r.id)
  if (undelivered.length > 0) {
    try {
      await db
        .update(accommodations)
        .set({ staleAvailabilityWarnedAt: null })
        .where(and(inArray(accommodations.id, undelivered), eq(accommodations.staleAvailabilityWarnedAt, now)))
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      result.failures.push(`alertes non distribuées non retirées (${undelivered.join(', ')}) : ${message}`)
    }
  }

  await sendAvailabilityResetDoneEmails({
    residences: resetNotices.filter((r) => resetIds.has(r.id)),
    force: options.sendOutsideProduction ?? false,
    failures: result.failures,
  })

  return result
}
