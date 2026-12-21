import { createHash, timingSafeEqual } from 'node:crypto'
import { inArray } from 'drizzle-orm'
import { z } from 'zod'
import { REMINDER_TAGS } from '~/enums/reminder-email'
import { db } from '~/server/db'
import { reminderEmails } from '~/server/db/schema/reminder-emails'
import { isReminderEmailEvent } from '~/server/reminders/email-status'
import { recordReminderEmailEvents, type TReminderEmailEventRecord } from '~/server/reminders/record-reminder-email-events'
import { REMINDER_TEMPLATE_IDS } from '~/server/reminders/reminder-templates'

/** Forme d'un événement du webhook transactionnel Brevo : seuls les champs utiles sont lus. */
const ZBrevoWebhookEvent = z.object({
  event: z.string(),
  'message-id': z.string().min(1),
  template_id: z.number().nullish(),
  tags: z.array(z.string()).nullish(),
  ts_event: z.number().nullish(),
  ts: z.number().nullish(),
  ts_epoch: z.number().nullish(),
})

type TBrevoWebhookEvent = z.infer<typeof ZBrevoWebhookEvent>

// Brevo envoie un objet par événement ; un tableau est accepté par prudence.
const ZBrevoWebhookBody = z.union([ZBrevoWebhookEvent, z.array(ZBrevoWebhookEvent)])

const REMINDER_TAG_VALUES = new Set(Object.values(REMINDER_TAGS))

const digest = (value: string) => createHash('sha256').update(value).digest()

/**
 * Brevo s'authentifie soit par jeton (`Authorization: Bearer <jeton>`), soit par identifiants dans
 * l'URL du webhook (`https://brevo:<jeton>@…`, transmis en `Basic`) : seul le mot de passe compte.
 * Comparaison en temps constant, pour ne pas laisser deviner le jeton caractère par caractère.
 */
export function isAuthorizedBrevoWebhook(authorization: string | null, token: string): boolean {
  if (!authorization) return false
  const [scheme, credentials = ''] = authorization.trim().split(/\s+/, 2)
  let received: string | null = null
  if (scheme.toLowerCase() === 'bearer') received = credentials
  if (scheme.toLowerCase() === 'basic') {
    const decoded = Buffer.from(credentials, 'base64').toString('utf8')
    const separator = decoded.indexOf(':')
    received = separator === -1 ? null : decoded.slice(separator + 1)
  }
  if (!received) return false
  return timingSafeEqual(digest(received), digest(token))
}

/** `ts_event` et `ts` sont en secondes ; `ts_epoch` est documenté en millisecondes mais parfois en secondes. */
const occurredAt = (event: TBrevoWebhookEvent, now: Date): Date => {
  const seconds = event.ts_event ?? event.ts
  if (seconds) return new Date(seconds * 1000)
  if (event.ts_epoch) return new Date(event.ts_epoch > 1e12 ? event.ts_epoch : event.ts_epoch * 1000)
  return now
}

/** Reconnaissable sans base : template ou tag de relance (absents de certains événements, comme `spam`). */
const looksLikeReminder = (event: TBrevoWebhookEvent) =>
  (event.template_id != null && REMINDER_TEMPLATE_IDS.includes(event.template_id)) ||
  (event.tags ?? []).some((tag) => REMINDER_TAG_VALUES.has(tag))

export type TBrevoWebhookResult = { stored: number; ignored: number }

/**
 * Enregistre les événements des relances gestionnaires et ignore le reste (liens de connexion,
 * alertes étudiantes…). Renvoie `null` si la charge utile n'a pas la forme attendue.
 */
export async function ingestBrevoWebhook(body: unknown, now = new Date()): Promise<TBrevoWebhookResult | null> {
  const parsed = ZBrevoWebhookBody.safeParse(body)
  if (!parsed.success) return null
  const received = Array.isArray(parsed.data) ? parsed.data : [parsed.data]
  const events = received.flatMap((event) => (isReminderEmailEvent(event.event) ? [{ ...event, event: event.event }] : []))

  const unresolved = [...new Set(events.filter((event) => !looksLikeReminder(event)).map((event) => event['message-id']))]
  const known =
    unresolved.length === 0
      ? new Set<string>()
      : new Set(
          (
            await db
              .select({ messageId: reminderEmails.messageId })
              .from(reminderEmails)
              .where(inArray(reminderEmails.messageId, unresolved))
          ).map((row) => row.messageId),
        )

  const records: TReminderEmailEventRecord[] = []
  for (const event of events) {
    if (!looksLikeReminder(event) && !known.has(event['message-id'])) continue
    records.push({ messageId: event['message-id'], event: event.event, occurredAt: occurredAt(event, now) })
  }

  await recordReminderEmailEvents(records)
  return { stored: records.length, ignored: received.length - records.length }
}
