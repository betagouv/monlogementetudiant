import { DAY_MS } from '~/utils/time'

export type InactivityReason = 'unprocessed_applications' | 'stale_availability'
export type SuspensionReason = 'manual' | InactivityReason

export const INACTIVITY_REASONS: InactivityReason[] = ['unprocessed_applications', 'stale_availability']

export const INACTIVITY_WARNING_DAYS: Record<InactivityReason, number> = {
  unprocessed_applications: 14,
  stale_availability: 30,
}

/** Délai sans action après l'alerte avant la suspension. */
export const SUSPENSION_NOTICE_DAYS = 7

/** Tolérance sur l'heure de passage du cron, pour qu'un préavis de N jours ne glisse pas à N + 1. */
export const CRON_RUN_TOLERANCE_MS = 12 * 60 * 60 * 1000

const SUSPENSION_NOTICE_MS = SUSPENSION_NOTICE_DAYS * DAY_MS - CRON_RUN_TOLERANCE_MS

const noticeElapsed = (warnedAt: Date | null, now: Date) => warnedAt !== null && warnedAt.getTime() <= now.getTime() - SUSPENSION_NOTICE_MS

export type ResidenceInactivityState = {
  /** Plus ancienne candidature encore à traiter, `null` s'il n'y en a pas. */
  pendingSince: Date | null
  /** Dernière mise à jour des disponibilités, `null` quand la règle ne s'applique pas (bailleur importé). */
  availabilitySince: Date | null
  warnedAt: Record<InactivityReason, Date | null>
  suspendedAt: Date | null
  suspensionReason: SuspensionReason | null
}

export type InactivityDecision = {
  clearWarnings: InactivityReason[]
  warn: InactivityReason[]
  suspend: InactivityReason | null
  resume: boolean
}

const sinceOf = (state: ResidenceInactivityState, reason: InactivityReason) =>
  reason === 'unprocessed_applications' ? state.pendingSince : state.availabilitySince

const isOverdue = (since: Date | null, days: number, now: Date) => since !== null && since.getTime() <= now.getTime() - days * DAY_MS

/**
 * `allowResume` : une suspension automatique n'est levée que sur une action du bailleur. Le cron ne la lève
 * jamais, sans quoi une candidature sortie de la fenêtre de rétention rouvrirait la résidence toute seule.
 */
export function decideInactivity(
  state: ResidenceInactivityState,
  now: Date,
  { allowResume }: { allowResume: boolean },
): InactivityDecision {
  const warningDue = (reason: InactivityReason) => isOverdue(sinceOf(state, reason), INACTIVITY_WARNING_DAYS[reason], now)

  const clearWarnings = INACTIVITY_REASONS.filter((reason) => state.warnedAt[reason] !== null && !warningDue(reason))

  const autoReason = state.suspendedAt !== null && state.suspensionReason !== 'manual' ? state.suspensionReason : null
  const resume = allowResume && autoReason !== null && !warningDue(autoReason)
  const suspended = state.suspendedAt !== null && !resume

  if (suspended) return { clearWarnings, warn: [], suspend: null, resume }

  const warn = INACTIVITY_REASONS.filter((reason) => warningDue(reason) && state.warnedAt[reason] === null)
  const suspend = INACTIVITY_REASONS.find((reason) => warningDue(reason) && noticeElapsed(state.warnedAt[reason], now)) ?? null

  return { clearWarnings, warn, suspend, resume }
}

/**
 * Point de départ du compteur de fraîcheur : dernière mise à jour, à défaut création, jamais avant le début
 * du suivi ni avant la fin du dernier préavis resté sans suite.
 */
export function availabilityClockStart({
  lastAvailabilityAt,
  createdAt,
  trackedSince,
  reminderExpiredAt = null,
}: {
  lastAvailabilityAt: Date | null
  createdAt: Date | null
  trackedSince: Date | null
  reminderExpiredAt?: Date | null
}): Date | null {
  return [lastAvailabilityAt ?? createdAt, trackedSince, reminderExpiredAt].reduce<Date | null>(
    (latest, date) => (date && (latest === null || date > latest) ? date : latest),
    null,
  )
}

export type AvailabilityResetState = {
  hasAvailability: boolean
  /** Dernière mise à jour des disponibilités par un gestionnaire, à défaut création de la résidence. */
  availabilitySince: Date | null
  warnedAt: Date | null
  /** Résidence suivie par `decideInactivity`, qui gère alors seule l'alerte. */
  inInactivityScope: boolean
}

export type AvailabilityResetAction = 'warn' | 'reset' | 'expire' | 'clear' | null

/**
 * Disponibilités périmées ou jamais renseignées : alerte à 30 jours. Sans action dans les 7 jours, les
 * disponibilités passent en « non communiquée » (`reset`) ; s'il n'y en a aucune, le préavis expire
 * (`expire`) et le compteur repart pour une nouvelle alerte 30 jours plus tard.
 */
export function decideAvailabilityReset(state: AvailabilityResetState, now: Date): AvailabilityResetAction {
  const stale = isOverdue(state.availabilitySince, INACTIVITY_WARNING_DAYS.stale_availability, now)

  if (stale && noticeElapsed(state.warnedAt, now)) {
    if (state.hasAvailability) return 'reset'
    return state.inInactivityScope ? null : 'expire'
  }
  if (state.inInactivityScope) return null
  if (stale && state.warnedAt === null) return 'warn'
  if (!stale && state.warnedAt !== null) return 'clear'
  return null
}
