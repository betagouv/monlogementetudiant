import { asc } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { EReminderType } from '~/enums/reminder-email'
import { reminderEmailEvents, reminderEmails } from '~/server/db/schema/reminder-emails'
import './helpers/setup-integration'
import { getTestDb } from './helpers/test-db'

const TOKEN = 'test-brevo-webhook-token'
const RECAP_TEMPLATE = 64
const MAGIC_LINK_TEMPLATE = 1
const TS = 1_794_000_000

const payload = (event: string, messageId: string, extra: Record<string, unknown> = {}) => ({
  event,
  email: 'jean@bailleur.fr',
  id: 123,
  date: '2026-11-05 10:00:00',
  'message-id': messageId,
  ts_event: TS,
  template_id: RECAP_TEMPLATE,
  tags: ['relance-recap-dispos'],
  ...extra,
})

async function callWebhook(body: unknown, authorization: string | null = `Bearer ${TOKEN}`) {
  const { POST } = await import('../app/api/brevo/webhook/route')
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (authorization) headers.Authorization = authorization
  return POST(
    new Request('http://localhost/api/brevo/webhook', {
      method: 'POST',
      headers,
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  )
}

const storedEvents = () =>
  getTestDb()
    .select({ messageId: reminderEmailEvents.messageId, event: reminderEmailEvents.event, occurredAt: reminderEmailEvents.occurredAt })
    .from(reminderEmailEvents)
    .orderBy(asc(reminderEmailEvents.messageId), asc(reminderEmailEvents.event))

const recordReminder = (messageId: string) =>
  getTestDb()
    .insert(reminderEmails)
    .values({ messageId, type: EReminderType.AVAILABILITY_MONTHLY_RECAP, recipientEmail: 'jean@bailleur.fr', sentAt: new Date(TS * 1000) })

describe('POST /api/brevo/webhook', () => {
  it('refuse une requête sans jeton ou avec un mauvais jeton', async () => {
    expect((await callWebhook(payload('delivered', '<m1>'), null)).status).toBe(401)
    expect((await callWebhook(payload('delivered', '<m1>'), 'Bearer mauvais')).status).toBe(401)
    expect(await storedEvents()).toEqual([])
  })

  it('accepte le jeton en Basic (identifiants dans l’URL du webhook)', async () => {
    const basic = `Basic ${Buffer.from(`brevo:${TOKEN}`).toString('base64')}`

    const response = await callWebhook(payload('delivered', '<m1>'), basic)

    expect(response.status).toBe(200)
    expect(await storedEvents()).toHaveLength(1)
  })

  it('enregistre un événement de relance, daté par ts_event', async () => {
    const response = await callWebhook(payload('opened', '<m1@smtp-relay.mailin.fr>'))

    expect(response.status).toBe(200)
    expect(await storedEvents()).toEqual([{ messageId: '<m1@smtp-relay.mailin.fr>', event: 'opened', occurredAt: new Date(TS * 1000) }])
  })

  it('est idempotent et garde la première occurrence', async () => {
    await callWebhook(payload('opened', '<m1>', { ts_event: TS + 60 }))
    await callWebhook(payload('opened', '<m1>', { ts_event: TS }))
    await callWebhook(payload('opened', '<m1>', { ts_event: TS + 120 }))

    expect(await storedEvents()).toEqual([{ messageId: '<m1>', event: 'opened', occurredAt: new Date(TS * 1000) }])
  })

  it('ignore les e-mails qui ne sont pas des relances', async () => {
    const response = await callWebhook(payload('delivered', '<magic>', { template_id: MAGIC_LINK_TEMPLATE, tags: [] }))

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ stored: 0, ignored: 1 })
    expect(await storedEvents()).toEqual([])
  })

  it('reconnaît une relance à son tag quand le template manque', async () => {
    await callWebhook(payload('delivered', '<m1>', { template_id: undefined }))

    expect(await storedEvents()).toHaveLength(1)
  })

  it('rattache un événement sans template ni tag (plainte spam) à une relance connue', async () => {
    await recordReminder('<known>')

    await callWebhook(payload('spam', '<known>', { template_id: undefined, tags: undefined }))
    await callWebhook(payload('spam', '<unknown>', { template_id: undefined, tags: undefined }))

    expect((await storedEvents()).map((e) => e.messageId)).toEqual(['<known>'])
  })

  it('ignore un type d’événement inconnu sans échouer', async () => {
    const response = await callWebhook(payload('nouvel_evenement', '<m1>'))

    expect(response.status).toBe(200)
    expect(await storedEvents()).toEqual([])
  })

  it('accepte un lot d’événements', async () => {
    await callWebhook([payload('request', '<m1>'), payload('delivered', '<m1>'), payload('click', '<m1>')])

    expect((await storedEvents()).map((e) => e.event)).toEqual(['click', 'delivered', 'request'])
  })

  it('rejette une charge utile invalide', async () => {
    expect((await callWebhook('pas du json')).status).toBe(400)
    expect((await callWebhook({ event: 'delivered' })).status).toBe(400)
  })
})
