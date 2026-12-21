/**
 * Événements Brevo d'un e-mail transactionnel, sous leur nom de webhook (champ `event`), et statut
 * affiché qu'on en déduit. Les événements arrivent dans n'importe quel ordre : le statut ne dépend
 * que de l'ensemble des événements reçus, pas de leur ordre d'arrivée.
 */

export const REMINDER_EMAIL_EVENTS = [
  'request',
  'delivered',
  'deferred',
  'soft_bounce',
  'hard_bounce',
  'invalid_email',
  'blocked',
  'error',
  'opened',
  'unique_opened',
  'proxy_open',
  'unique_proxy_open',
  'click',
  'spam',
  'unsubscribed',
] as const

export type TReminderEmailEvent = (typeof REMINDER_EMAIL_EVENTS)[number]

export const isReminderEmailEvent = (value: string): value is TReminderEmailEvent => REMINDER_EMAIL_EVENTS.some((event) => event === value)

export type TBrevoEmailStatus = 'sent' | 'deferred' | 'delivered' | 'opened' | 'clicked' | 'bounced' | 'blocked' | 'error'

/** Un échec l'emporte sur toute progression : un e-mail rejeté ne peut pas être « ouvert ». */
const FAILURE_STATUS: [TReminderEmailEvent, TBrevoEmailStatus][] = [
  ['hard_bounce', 'bounced'],
  ['invalid_email', 'bounced'],
  ['blocked', 'blocked'],
  ['error', 'error'],
]

/**
 * Du plus avancé au moins avancé. Les ouvertures par proxy (Apple Mail…) et la plainte pour spam
 * prouvent la remise, pas une lecture. Un désabonnement passe par le lien de l'e-mail : il a été lu.
 */
const PROGRESS_STATUS: [TReminderEmailEvent, TBrevoEmailStatus][] = [
  ['click', 'clicked'],
  ['opened', 'opened'],
  ['unique_opened', 'opened'],
  ['unsubscribed', 'opened'],
  ['delivered', 'delivered'],
  ['proxy_open', 'delivered'],
  ['unique_proxy_open', 'delivered'],
  ['spam', 'delivered'],
  ['soft_bounce', 'deferred'],
  ['deferred', 'deferred'],
]

export function emailStatus(events: Iterable<string>): TBrevoEmailStatus {
  const received = new Set(events)
  const failure = FAILURE_STATUS.find(([event]) => received.has(event))
  if (failure) return failure[1]
  return PROGRESS_STATUS.find(([event]) => received.has(event))?.[1] ?? 'sent'
}
