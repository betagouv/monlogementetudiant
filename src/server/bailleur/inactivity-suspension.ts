import { and, eq, inArray, max, min, ne, type SQL, sql } from 'drizzle-orm'
import { EContactStatus } from '~/enums/contact-status'
import { EOwnerContactMode } from '~/enums/owner-contact-mode'
import { EReminderType } from '~/enums/reminder-email'
import { visibleContactRequest, visibleDossierFacileApplication } from '~/server/candidatures/visibility'
import { db } from '~/server/db'
import { accommodationAddresses } from '~/server/db/schema/accommodation-addresses'
import { accommodationTypologies } from '~/server/db/schema/accommodation-typologies'
import { accommodations } from '~/server/db/schema/accommodations'
import { user } from '~/server/db/schema/auth'
import { bailleurAccommodationScopes } from '~/server/db/schema/bailleur-accommodation-scopes'
import { cities } from '~/server/db/schema/cities'
import { contactRequests } from '~/server/db/schema/contacts'
import { dossierFacileApplications, dossierFacileTenants } from '~/server/db/schema/dossier-facile'
import { owners } from '~/server/db/schema/owners'
import { env } from '~/server/env'
import type { TReminderRecord } from '~/server/reminders/record-reminder-email'
import { recordReminderEmail } from '~/server/reminders/record-reminder-email'
import { logActivity } from '~/server/services/activity-logger'
import {
  sendApplicationsAutoSuspendedEmail,
  sendApplicationsInactivityWarningEmail,
  sendApplicationsStaleAvailabilitySuspendedEmail,
} from '~/server/services/brevo'
import { maskEmail } from '~/utils/mask-email'
import {
  availabilityClockStart,
  decideInactivity,
  INACTIVITY_WARNING_DAYS,
  type InactivityDecision,
  type InactivityReason,
  type ResidenceInactivityState,
  SUSPENSION_NOTICE_DAYS,
} from './inactivity-rules'
import type { BailleurPermission } from './permissions'
import { residenceLabel } from './residence-label'

type EvaluatedResidence = Awaited<ReturnType<typeof evaluateResidences>>[number]

const REASON_SUBJECTS: Record<InactivityReason, string> = {
  unprocessed_applications: 'candidatures non traitées',
  stale_availability: 'disponibilités non mises à jour',
}

const overdueSubject = (reason: InactivityReason) => `${REASON_SUBJECTS[reason]} depuis plus de ${INACTIVITY_WARNING_DAYS[reason]} jours`

const SUSPENSION_CONSEQUENCES: Record<InactivityReason, string> = {
  unprocessed_applications: 'suspension des candidatures',
  stale_availability: 'suspension des candidatures et disponibilités passées en « non communiquée »',
}

const warningLine = (reason: InactivityReason) =>
  `${overdueSubject(reason)}, ${SUSPENSION_CONSEQUENCES[reason]} dans ${SUSPENSION_NOTICE_DAYS} jours sans action`

const suspensionLine = (reason: InactivityReason) =>
  `${overdueSubject(reason)}, sans action ${SUSPENSION_NOTICE_DAYS} jours après l’alerte : ${SUSPENSION_CONSEQUENCES[reason]}`

const REASON_PERMISSIONS: Record<InactivityReason, BailleurPermission> = {
  unprocessed_applications: 'manage_applications',
  stale_availability: 'manage_residences',
}

const CONTACTS_URL = `${env.BASE_URL}/bailleur/contacts`
const RESIDENCES_URL = `${env.BASE_URL}/bailleur/residences`

/** Résidences suivies par `decideInactivity` — miroir des deux premières conditions de `evaluateResidences`. */
export const inInactivityScope = (residence: { contactMode: EOwnerContactMode; acceptsApplications: boolean; published: boolean }) =>
  residence.contactMode !== EOwnerContactMode.NONE && residence.acceptsApplications && residence.published

/** Résidences ouvertes aux candidatures d'un bailleur ayant choisi un parcours, avec ce qu'il faut pour les juger. */
export async function evaluateResidences({
  accommodationIds,
  ownerSlug,
  publishedOnly = false,
}: {
  accommodationIds?: number[]
  ownerSlug?: string
  publishedOnly?: boolean
} = {}) {
  const pendingContactsSince = db
    .select({ since: min(sql`coalesce(${contactRequests.reviewedAt}, ${contactRequests.confirmedAt}, ${contactRequests.createdAt})`) })
    .from(contactRequests)
    .where(
      and(
        eq(contactRequests.accommodationId, accommodations.id),
        eq(contactRequests.status, EContactStatus.A_CONTACTER),
        visibleContactRequest(),
      ),
    )

  const pendingApplicationsSince = db
    .select({ since: min(sql`coalesce(${dossierFacileApplications.reviewedAt}, ${dossierFacileApplications.createdAt})`) })
    .from(dossierFacileApplications)
    .innerJoin(dossierFacileTenants, eq(dossierFacileApplications.tenantId, dossierFacileTenants.id))
    .where(
      and(
        eq(dossierFacileApplications.accommodationSlug, accommodations.slug),
        eq(dossierFacileApplications.status, EContactStatus.A_MODERER),
        visibleDossierFacileApplication(),
      ),
    )

  const lastAvailabilityAt = db
    .select({ at: max(accommodationTypologies.availabilityUpdatedAt) })
    .from(accommodationTypologies)
    .where(eq(accommodationTypologies.accommodationId, accommodations.id))

  const conditions: Array<SQL | undefined> = [
    ne(owners.contactMode, EOwnerContactMode.NONE),
    eq(accommodations.acceptsApplications, true),
    accommodationIds ? inArray(accommodations.id, accommodationIds) : undefined,
    ownerSlug ? eq(owners.slug, ownerSlug) : undefined,
    publishedOnly ? eq(accommodations.published, true) : undefined,
  ]

  return db
    .select({
      id: accommodations.id,
      name: accommodations.name,
      cityName: cities.name,
      slug: accommodations.slug,
      createdAt: accommodations.createdAt,
      suspendedAt: accommodations.applicationsSuspendedAt,
      suspensionReason: accommodations.applicationsSuspensionReason,
      unprocessedApplicationsWarnedAt: accommodations.unprocessedApplicationsWarnedAt,
      staleAvailabilityWarnedAt: accommodations.staleAvailabilityWarnedAt,
      ownerId: owners.id,
      ownerName: owners.name,
      contactMode: owners.contactMode,
      availabilityImported: owners.availabilityImported,
      availabilityTrackedSince: owners.availabilityTrackedSince,
      pendingContactsSince: sql`(${pendingContactsSince})`.mapWith(contactRequests.createdAt),
      pendingApplicationsSince: sql`(${pendingApplicationsSince})`.mapWith(dossierFacileApplications.createdAt),
      lastAvailabilityAt: sql`(${lastAvailabilityAt})`.mapWith(accommodationTypologies.availabilityUpdatedAt),
    })
    .from(accommodations)
    .innerJoin(owners, eq(owners.id, accommodations.ownerId))
    .leftJoin(
      accommodationAddresses,
      and(eq(accommodationAddresses.accommodationId, accommodations.id), eq(accommodationAddresses.isMain, true)),
    )
    .leftJoin(cities, eq(accommodationAddresses.cityId, cities.id))
    .where(and(...conditions))
}

export function toInactivityState(residence: EvaluatedResidence): ResidenceInactivityState {
  return {
    pendingSince:
      residence.contactMode === EOwnerContactMode.DOSSIER_FACILE ? residence.pendingApplicationsSince : residence.pendingContactsSince,
    availabilitySince: residence.availabilityImported
      ? null
      : availabilityClockStart({
          lastAvailabilityAt: residence.lastAvailabilityAt,
          createdAt: residence.createdAt,
          trackedSince: residence.availabilityTrackedSince,
        }),
    warnedAt: {
      unprocessed_applications: residence.unprocessedApplicationsWarnedAt,
      stale_availability: residence.staleAvailabilityWarnedAt,
    },
    suspendedAt: residence.suspendedAt,
    suspensionReason: residence.suspensionReason,
  }
}

const WARNED_AT_COLUMN = {
  unprocessed_applications: 'unprocessedApplicationsWarnedAt',
  stale_availability: 'staleAvailabilityWarnedAt',
} as const

async function applyDecision(residence: EvaluatedResidence, decision: InactivityDecision, now: Date) {
  const set: Partial<typeof accommodations.$inferInsert> = {}
  for (const reason of decision.clearWarnings) set[WARNED_AT_COLUMN[reason]] = null
  for (const reason of decision.warn) set[WARNED_AT_COLUMN[reason]] = now
  if (decision.resume) {
    // Comme la reprise manuelle : le cycle alerte → suspension repart de zéro.
    set.unprocessedApplicationsWarnedAt = null
    set.staleAvailabilityWarnedAt = null
    set.applicationsSuspendedAt = null
    set.applicationsSuspendedById = null
    set.applicationsSuspensionReason = null
  }
  if (decision.suspend) {
    set.applicationsSuspendedAt = now
    set.applicationsSuspendedById = null
    set.applicationsSuspensionReason = decision.suspend
  }
  if (Object.keys(set).length === 0) return

  await db.update(accommodations).set(set).where(eq(accommodations.id, residence.id))

  const log = (action: string, metadata: Record<string, unknown>) =>
    logActivity({
      action,
      entityType: 'accommodation',
      entityName: residence.name,
      ownerId: residence.ownerId,
      ownerName: residence.ownerName,
      metadata: { slug: residence.slug, ...metadata },
    })

  if (decision.resume) await log('accommodation.applications_auto_resumed', { reason: residence.suspensionReason })
  for (const reason of decision.warn) await log('accommodation.applications_inactivity_warned', { reason })
  if (decision.suspend) await log('accommodation.applications_auto_suspended', { reason: decision.suspend })
}

/**
 * Le préavis de suspension court à partir de `*WarnedAt`. Un avertissement qu'aucun destinataire n'a
 * reçu (Brevo indisponible…) ne doit pas faire courir ce délai : on le retire, et le passage suivant
 * du cron le renverra. Une résidence sans aucun destinataire garde son avertissement, faute de
 * quiconque à prévenir. Seul l'horodatage posé par ce passage est retiré.
 */
async function withdrawUndeliveredWarnings(warnings: Notice[], delivery: TNoticeDelivery, warnedAt: Date, failures: string[]) {
  for (const { residence, reason } of warnings) {
    const key = noticeKey(residence.id, reason)
    if (!delivery.addressed.has(key) || delivery.delivered.has(key)) continue
    const column = accommodations[WARNED_AT_COLUMN[reason]]
    try {
      await db
        .update(accommodations)
        .set({ [WARNED_AT_COLUMN[reason]]: null })
        .where(and(eq(accommodations.id, residence.id), eq(column, warnedAt)))
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      failures.push(`${residence.id} : avertissement non distribué non retiré (${message})`)
    }
  }
}

const hasAction = (decision: InactivityDecision) =>
  decision.clearWarnings.length > 0 || decision.warn.length > 0 || decision.suspend !== null || decision.resume

/**
 * Levée immédiate d'une suspension automatique dès que la cause disparaît (candidature traitée,
 * disponibilités mises à jour), sans attendre le prochain passage du cron. N'alerte ni ne suspend.
 */
export async function resumeIfResolved(accommodationId: number, now = new Date()) {
  try {
    const [residence] = await evaluateResidences({ accommodationIds: [accommodationId] })
    if (!residence) return
    const decision = decideInactivity(toInactivityState(residence), now, { allowResume: true })
    await applyDecision(residence, { clearWarnings: decision.clearWarnings, warn: [], suspend: null, resume: decision.resume }, now)
  } catch (err) {
    console.error('Erreur levée de suspension automatique', err)
  }
}

export type Member = {
  id: string
  email: string
  firstname: string
  ownerId: number
  bailleurRole: 'administrator' | 'gestionnaire' | null
  bailleurPermissions: BailleurPermission[]
  scope: Set<number> | null
}

export async function loadMembers(ownerIds: number[]): Promise<Member[]> {
  if (ownerIds.length === 0) return []
  const rows = await db
    .select({
      id: user.id,
      email: user.email,
      firstname: user.firstname,
      ownerId: user.ownerId,
      bailleurRole: user.bailleurRole,
      bailleurPermissions: user.bailleurPermissions,
      applicationScopeRestricted: user.applicationScopeRestricted,
    })
    .from(user)
    .where(and(inArray(user.ownerId, ownerIds), eq(user.role, 'owner'), eq(user.banned, false)))

  const restrictedIds = rows.filter((r) => r.applicationScopeRestricted).map((r) => r.id)
  const scopeRows =
    restrictedIds.length > 0
      ? await db
          .select({ userId: bailleurAccommodationScopes.userId, accommodationId: bailleurAccommodationScopes.accommodationId })
          .from(bailleurAccommodationScopes)
          .where(inArray(bailleurAccommodationScopes.userId, restrictedIds))
      : []

  return rows.map(({ applicationScopeRestricted, ownerId, ...rest }) => ({
    ...rest,
    ownerId: ownerId as number,
    scope: applicationScopeRestricted ? new Set(scopeRows.filter((s) => s.userId === rest.id).map((s) => s.accommodationId)) : null,
  }))
}

/** Administrateurs du bailleur, et gestionnaires qui ont la résidence dans leur périmètre avec l'autorisation concernée. */
export const inactivityRecipients = (members: Member[], residence: { id: number; ownerId: number }, reason: InactivityReason) =>
  members.filter((m) => {
    if (m.ownerId !== residence.ownerId) return false
    if (m.bailleurRole === 'administrator') return true
    if (m.bailleurRole !== 'gestionnaire' || !m.bailleurPermissions.includes(REASON_PERMISSIONS[reason])) return false
    return m.scope === null || m.scope.has(residence.id)
  })

type Notice = {
  residence: { id: number; name: string; cityName: string | null; ownerId: number; ownerName: string }
  reason: InactivityReason
}

type ReminderItem = TReminderRecord['items'][number]

/** Couples `résidence:motif` adressés à au moins un destinataire, et ceux dont un e-mail est bien parti. */
export type TNoticeDelivery = { addressed: Set<string>; delivered: Set<string> }

const noticeKey = (residenceId: number, reason: InactivityReason) => `${residenceId}:${reason}`

export async function sendGroupedEmails(
  notices: Notice[],
  members: Member[],
  send: typeof sendApplicationsInactivityWarningEmail,
  describe: (reason: InactivityReason) => string,
  failures: string[],
  force: boolean,
  type: EReminderType,
  url = CONTACTS_URL,
  delivery?: TNoticeDelivery,
) {
  const byRecipient = new Map<string, { member: Member; ownerName: string; lines: string[]; items: Map<string, ReminderItem> }>()
  for (const { residence, reason } of notices) {
    for (const member of inactivityRecipients(members, residence, reason)) {
      const entry = byRecipient.get(member.id) ?? {
        member,
        ownerName: residence.ownerName,
        lines: [],
        items: new Map<string, ReminderItem>(),
      }
      const detail = describe(reason)
      const label = residenceLabel(residence.name, residence.cityName)
      entry.lines.push(detail ? `${label} : ${detail}` : label)
      entry.items.set(noticeKey(residence.id, reason), { accommodationId: residence.id, reason })
      byRecipient.set(member.id, entry)
      delivery?.addressed.add(noticeKey(residence.id, reason))
    }
  }

  for (const { member, ownerName, lines, items } of byRecipient.values()) {
    try {
      const reasons = [...new Set([...items.values()].map((item) => item.reason))]
      const messageId = await send(member.email, { firstname: member.firstname, ownerName, residences: lines, url }, { force, reasons })
      for (const key of items.keys()) delivery?.delivered.add(key)
      if (messageId) {
        await recordReminderEmail({
          messageId,
          type,
          userId: member.id,
          ownerId: member.ownerId,
          recipientEmail: member.email,
          sentAt: new Date(),
          items: [...items.values()],
        })
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      failures.push(`e-mail ${maskEmail(member.email)} : ${message}`)
    }
  }
}

type InactivityCheckOptions = { dryRun?: boolean; verbose?: boolean; now?: Date; ownerSlug?: string; sendOutsideProduction?: boolean }

export type InactivityCheckResult = { warned: number; suspended: number; cleared: number; failures: string[] }

export async function runInactivityCheck(options: InactivityCheckOptions = {}): Promise<InactivityCheckResult> {
  const now = options.now ?? new Date()
  const plans = (await evaluateResidences({ ownerSlug: options.ownerSlug, publishedOnly: true }))
    .map((residence) => ({ residence, decision: decideInactivity(toInactivityState(residence), now, { allowResume: false }) }))
    .filter(({ decision }) => hasAction(decision))

  const result: InactivityCheckResult = {
    warned: plans.filter((p) => p.decision.warn.length > 0).length,
    suspended: plans.filter((p) => p.decision.suspend).length,
    cleared: plans.filter((p) => p.decision.clearWarnings.length > 0).length,
    failures: [],
  }

  if (options.verbose) {
    for (const { residence, decision } of plans) {
      console.log(`  ${residence.name} (${residence.ownerName}) : ${JSON.stringify(decision)}`)
    }
  }
  if (options.dryRun) return result

  const warnings: Notice[] = []
  const suspensions: Notice[] = []
  for (const { residence, decision } of plans) {
    try {
      await applyDecision(residence, decision, now)
      for (const reason of decision.warn) warnings.push({ residence, reason })
      if (decision.suspend) suspensions.push({ residence, reason: decision.suspend })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      result.failures.push(`${residence.slug} : ${message}`)
    }
  }

  const members = await loadMembers([...new Set([...warnings, ...suspensions].map((n) => n.residence.ownerId))])
  const force = options.sendOutsideProduction ?? false
  const delivery: TNoticeDelivery = { addressed: new Set(), delivered: new Set() }
  await sendGroupedEmails(
    warnings,
    members,
    sendApplicationsInactivityWarningEmail,
    warningLine,
    result.failures,
    force,
    EReminderType.APPLICATIONS_INACTIVITY_WARNING,
    CONTACTS_URL,
    delivery,
  )
  await withdrawUndeliveredWarnings(warnings, delivery, now, result.failures)
  await sendGroupedEmails(
    suspensions.filter((n) => n.reason === 'unprocessed_applications'),
    members,
    sendApplicationsAutoSuspendedEmail,
    suspensionLine,
    result.failures,
    force,
    EReminderType.APPLICATIONS_AUTO_SUSPENDED,
  )
  await sendGroupedEmails(
    suspensions.filter((n) => n.reason === 'stale_availability'),
    members,
    sendApplicationsStaleAvailabilitySuspendedEmail,
    () => '',
    result.failures,
    force,
    EReminderType.APPLICATIONS_AUTO_SUSPENDED,
    RESIDENCES_URL,
  )

  return result
}
