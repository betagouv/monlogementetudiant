import { z } from 'zod'
import { env } from '~/server/env'
import type { TReminderEmailEvent } from '~/server/reminders/email-status'

const EVENTS_PAGE_SIZE = 2500
const BLOCKED_PAGE_SIZE = 100
const MAX_CHUNK_DAYS = 90
const DAY_MS = 86_400_000

/**
 * `GET /smtp/statistics/events` est limité par Brevo à 5 requêtes par minute (offre de base) : on
 * espace les appels, et on attend la fenêtre suivante sur un 429. Réservé au rattrapage ponctuel de
 * l'historique (`mle backfill-reminder-events`) : l'écran d'administration lit les événements reçus
 * par webhook (`/api/brevo/webhook`).
 */
const EVENTS_MIN_INTERVAL_MS = 13_000
const RATE_LIMIT_WAIT_MS = 61_000
const MAX_RATE_LIMIT_RETRIES = 5

/** Noms de l'API d'événements → noms du webhook, seul vocabulaire stocké en base. */
const API_EVENT_NAMES: Record<string, TReminderEmailEvent> = {
  requests: 'request',
  delivered: 'delivered',
  deferred: 'deferred',
  softBounces: 'soft_bounce',
  hardBounces: 'hard_bounce',
  invalid: 'invalid_email',
  blocked: 'blocked',
  error: 'error',
  opened: 'opened',
  clicks: 'click',
  spam: 'spam',
  unsubscribed: 'unsubscribed',
  loadedByProxy: 'proxy_open',
}

const ZBrevoEvent = z.object({
  date: z.string(),
  event: z.string(),
  messageId: z.string(),
})

const ZBrevoEventsResponse = z.object({ events: z.array(ZBrevoEvent).optional() })

export type TBrevoApiEvent = { messageId: string; event: TReminderEmailEvent; occurredAt: Date }

export const BLOCKED_REASONS = [
  'unsubscribedViaEmail',
  'unsubscribedViaMA',
  'unsubscribedViaApi',
  'adminBlocked',
  'hardBounce',
  'contactFlaggedAsSpam',
] as const

export type TBlockedReason = (typeof BLOCKED_REASONS)[number]

export type TBlockedContact = { email: string; blockedAt: Date; reason: TBlockedReason | null }

const ZBlockedContactsResponse = z.object({
  contacts: z
    .array(
      z.object({
        email: z.string(),
        blockedAt: z.string(),
        reason: z.object({ code: z.string().nullish() }).nullish(),
      }),
    )
    .optional(),
})

const toDay = (ms: number) => new Date(ms).toISOString().slice(0, 10)
const dayMs = (day: string) => Date.parse(`${day}T00:00:00.000Z`)

const splitRange = (from: string, to: string): { start: string; end: string }[] => {
  const chunks: { start: string; end: string }[] = []
  let start = dayMs(from)
  while (start <= dayMs(to)) {
    const end = Math.min(start + (MAX_CHUNK_DAYS - 1) * DAY_MS, dayMs(to))
    chunks.push({ start: toDay(start), end: toDay(end) })
    start = end + DAY_MS
  }
  return chunks
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

class BrevoHttpError extends Error {
  constructor(
    path: string,
    readonly status: number,
  ) {
    super(`Brevo ${path} failed: ${status}`)
  }
}

const brevoGet = async (endpoint: string, params: Record<string, string | number>) => {
  const url = new URL(endpoint)
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value))

  const response = await fetch(url.toString(), {
    headers: { 'api-key': env.BREVO_API_KEY, accept: 'application/json' },
    next: { revalidate: 300 },
    signal: AbortSignal.timeout(15_000),
  })
  if (!response.ok) throw new BrevoHttpError(url.pathname, response.status)
  return response.json()
}

/** Appels espacés d'au moins `minIntervalMs`, et nouvel essai après une minute sur un 429. */
const createThrottledGet = (minIntervalMs: number, wait: (ms: number) => Promise<unknown>) => {
  let lastCallAt = 0
  return async (endpoint: string, params: Record<string, string | number>) => {
    for (let attempt = 0; ; attempt++) {
      const delay = lastCallAt + minIntervalMs - Date.now()
      if (lastCallAt > 0 && delay > 0) await wait(delay)
      lastCallAt = Date.now()
      try {
        return await brevoGet(endpoint, params)
      } catch (error) {
        const rateLimited = error instanceof BrevoHttpError && error.status === 429
        if (!rateLimited || attempt >= MAX_RATE_LIMIT_RETRIES) throw error
        await wait(RATE_LIMIT_WAIT_MS)
      }
    }
  }
}

/**
 * Événements de relance d'un template sur une période, pour le rattrapage de l'historique.
 * Lent par construction (une requête toutes les 13 s) : ne jamais l'appeler depuis une requête web.
 */
export const fetchReminderEventsFromApi = async ({
  templateIds,
  from,
  to,
  onPage,
  wait = sleep,
}: {
  templateIds: readonly number[]
  from: string
  to: string
  onPage?: (info: { templateId: number; start: string; end: string; offset: number; count: number }) => void
  wait?: (ms: number) => Promise<unknown>
}): Promise<TBrevoApiEvent[]> => {
  const get = createThrottledGet(EVENTS_MIN_INTERVAL_MS, wait)
  const events: TBrevoApiEvent[] = []
  for (const templateId of templateIds) {
    for (const { start, end } of splitRange(from, to)) {
      let offset = 0
      while (true) {
        const json = await get(env.BREVO_EVENTS_API_URL, { templateId, startDate: start, endDate: end, limit: EVENTS_PAGE_SIZE, offset })
        const parsed = ZBrevoEventsResponse.safeParse(json)
        if (!parsed.success) throw new Error('Réponse Brevo invalide')
        const page = parsed.data.events ?? []
        onPage?.({ templateId, start, end, offset, count: page.length })
        for (const event of page) {
          const name = API_EVENT_NAMES[event.event]
          const occurredAt = new Date(event.date)
          if (name && !Number.isNaN(occurredAt.getTime())) events.push({ messageId: event.messageId, event: name, occurredAt })
        }
        if (page.length < EVENTS_PAGE_SIZE) break
        offset += EVENTS_PAGE_SIZE
      }
    }
  }
  return events
}

export const isBlockedReason = (code: string | null | undefined): code is TBlockedReason =>
  BLOCKED_REASONS.some((reason) => reason === code)

export const fetchBlockedContacts = async (): Promise<TBlockedContact[]> => {
  const contacts: TBlockedContact[] = []
  let offset = 0
  while (true) {
    const json = await brevoGet(env.BREVO_BLOCKED_CONTACTS_API_URL, { limit: BLOCKED_PAGE_SIZE, offset })
    const parsed = ZBlockedContactsResponse.safeParse(json)
    if (!parsed.success) throw new Error('Réponse Brevo invalide')
    const page = parsed.data.contacts ?? []
    for (const c of page) {
      const code = c.reason?.code
      contacts.push({
        email: c.email.toLowerCase(),
        blockedAt: new Date(c.blockedAt),
        reason: isBlockedReason(code) ? code : null,
      })
    }
    if (page.length < BLOCKED_PAGE_SIZE) break
    offset += BLOCKED_PAGE_SIZE
  }
  return contacts
}
