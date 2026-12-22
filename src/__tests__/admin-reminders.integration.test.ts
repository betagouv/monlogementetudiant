import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EReminderType } from '~/enums/reminder-email'
import { reminderEmails } from '~/server/db/schema/reminder-emails'
import type { TReminderEmailEvent } from '~/server/reminders/email-status'
import { recordReminderEmail } from '~/server/reminders/record-reminder-email'
import { recordReminderEmailEvents } from '~/server/reminders/record-reminder-email-events'
import { createAccommodation, createOwner, createUser } from './fixtures/factories'
import './helpers/setup-integration'
import { adminCaller, ownerCaller } from './helpers/test-caller'
import { getTestDb } from './helpers/test-db'

const range = { from: '2026-11-01', to: '2026-11-30' }
const sentAt = '2026-11-05T09:00:00.000Z'

type TContact = { email: string; blockedAt: string; senderEmail: string; reason: { code: string } }

const stubBrevo = ({ contacts = [] }: { contacts?: TContact[] }) => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL) => {
      const url = new URL(String(input))
      if (url.pathname.endsWith('/blockedContacts')) {
        return { ok: true, status: 200, json: async () => ({ contacts: url.searchParams.get('offset') === '0' ? contacts : [] }) }
      }
      throw new Error(`Appel Brevo inattendu : ${url.pathname}`)
    }),
  )
}

type TSent = {
  messageId: string
  email: string
  type?: EReminderType
  at?: string
  userId?: string
  ownerId?: number
  events?: TReminderEmailEvent[]
}

const sent = async ({
  messageId,
  email,
  type = EReminderType.AVAILABILITY_MONTHLY_RECAP,
  at = sentAt,
  userId,
  ownerId,
  events = [],
}: TSent) => {
  await getTestDb()
    .insert(reminderEmails)
    .values({ messageId, type, userId, ownerId, recipientEmail: email, sentAt: new Date(at) })
  await recordReminderEmailEvents(events.map((event) => ({ messageId, event, occurredAt: new Date(at) })))
}

beforeEach(async () => {
  await createUser({ id: 'test-admin-id', name: 'Test Admin', email: 'admin@test.com', role: 'admin' })
  await createUser({ id: 'test-owner-id', name: 'Test Owner', email: 'owner@test.com', role: 'owner' })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('admin.reminders.sentEmails', () => {
  it('liste les relances parties avec destinataire, statut et efficacité', async () => {
    await createUser({
      id: 'jean-id',
      name: 'Jean Dupont',
      firstname: 'Jean',
      lastname: 'Dupont',
      email: 'Jean@Bailleur.fr',
      role: 'owner',
    })
    const owner = await createOwner({ name: 'Bailleur Jean', slug: 'bailleur-jean', userId: 'jean-id' })
    const res = await createAccommodation({ slug: 'res-jean', name: 'Res Jean', ownerId: owner.id })
    await recordReminderEmail({
      messageId: 'm-jean',
      type: EReminderType.AVAILABILITY_MONTHLY_RECAP,
      userId: 'jean-id',
      ownerId: owner.id,
      recipientEmail: 'Jean@Bailleur.fr',
      sentAt: new Date(sentAt),
      items: [{ accommodationId: res.id, reason: 'stale_availability' }],
    })
    await recordReminderEmailEvents(
      (['request', 'delivered', 'opened'] as const).map((event) => ({ messageId: 'm-jean', event, occurredAt: new Date(sentAt) })),
    )

    const result = await adminCaller.admin.reminders.sentEmails(range)

    expect(result.rows).toHaveLength(1)
    expect(result.rows[0]).toMatchObject({
      messageId: 'm-jean',
      type: EReminderType.AVAILABILITY_MONTHLY_RECAP,
      email: 'jean@bailleur.fr',
      userName: 'Jean Dupont',
      ownerId: owner.id,
      ownerName: 'Bailleur Jean',
      status: 'opened',
      residencesCount: 1,
    })
    expect(result.rows[0].efficacy).not.toBe('not_measured')
    expect(result.summary).toMatchObject({ sent: 1, delivered: 1, opened: 1 })
  })

  it("n'appelle jamais Brevo", async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    await sent({ messageId: 'm-1', email: 'a@x.fr', events: ['request', 'delivered'] })

    await adminCaller.admin.reminders.sentEmails(range)
    await adminCaller.admin.reminders.sentEmails({ ...range, page: 2 })

    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('affiche « Envoyé » tant que Brevo n’a rien transmis, et fait primer un rejet sur la progression', async () => {
    await sent({ messageId: 'm-silent', email: 'a@x.fr' })
    await sent({ messageId: 'm-bounced', email: 'b@x.fr', events: ['request', 'delivered', 'hard_bounce'] })

    const result = await adminCaller.admin.reminders.sentEmails(range)

    const status = Object.fromEntries(result.rows.map((row) => [row.messageId, row.status]))
    expect(status).toEqual({ 'm-silent': 'sent', 'm-bounced': 'bounced' })
    expect(result.summary).toMatchObject({ sent: 2, delivered: 0, opened: 0 })
  })

  it('compte les tuiles sur tout le résultat filtré', async () => {
    for (let i = 0; i < 30; i++) await sent({ messageId: `m-${i}`, email: `u${i}@x.fr`, events: ['request', 'delivered'] })

    const result = await adminCaller.admin.reminders.sentEmails(range)

    expect(result.rows).toHaveLength(25)
    expect(result.total).toBe(30)
    expect(result.pageCount).toBe(2)
    expect(result.summary.sent).toBe(30)
    expect(result.summary.delivered).toBe(30)
  })

  it('ne garde que la période demandée, bornes incluses', async () => {
    await sent({ messageId: 'm-before', email: 'a@x.fr', at: '2026-10-31T23:59:00.000Z' })
    await sent({ messageId: 'm-first', email: 'a@x.fr', at: '2026-11-01T00:00:00.000Z' })
    await sent({ messageId: 'm-last', email: 'a@x.fr', at: '2026-11-30T23:59:00.000Z' })
    await sent({ messageId: 'm-after', email: 'a@x.fr', at: '2026-12-01T00:00:00.000Z' })

    const result = await adminCaller.admin.reminders.sentEmails(range)

    expect(result.rows.map((r) => r.messageId)).toEqual(['m-last', 'm-first'])
  })

  it('filtre par type de relance', async () => {
    await sent({ messageId: 'm-recap', email: 'a@x.fr' })
    await sent({ messageId: 'm-warn', email: 'b@x.fr', type: EReminderType.APPLICATIONS_INACTIVITY_WARNING })

    const result = await adminCaller.admin.reminders.sentEmails({ ...range, type: EReminderType.APPLICATIONS_INACTIVITY_WARNING })

    expect(result.rows.map((r) => r.messageId)).toEqual(['m-warn'])
    expect(result.rows[0].type).toBe(EReminderType.APPLICATIONS_INACTIVITY_WARNING)
    expect(result.summary.sent).toBe(1)
  })

  it('garde une relance dont le compte destinataire a été supprimé', async () => {
    await sent({ messageId: 'm-orphan', email: 'parti@x.fr' })

    const result = await adminCaller.admin.reminders.sentEmails(range)

    expect(result.rows[0]).toMatchObject({ email: 'parti@x.fr', userName: null, ownerId: null, ownerName: null })
  })

  it('filtre par recherche sur l’adresse, le nom ou le bailleur', async () => {
    await createUser({ id: 'jean-id', name: 'Jean Dupont', email: 'jean@bailleur.fr', role: 'owner' })
    const owner = await createOwner({ name: 'Habitat Solidaire', slug: 'habitat', userId: 'jean-id' })
    await sent({ messageId: 'm-1', email: 'jean@bailleur.fr', userId: 'jean-id', ownerId: owner.id })
    await sent({ messageId: 'm-2', email: 'autre@x.fr' })

    const byOwner = await adminCaller.admin.reminders.sentEmails({ ...range, search: 'habitat' })
    expect(byOwner.rows.map((r) => r.messageId)).toEqual(['m-1'])

    const byName = await adminCaller.admin.reminders.sentEmails({ ...range, search: 'dupont' })
    expect(byName.rows.map((r) => r.messageId)).toEqual(['m-1'])

    const byEmail = await adminCaller.admin.reminders.sentEmails({ ...range, search: 'AUTRE@' })
    expect(byEmail.rows.map((r) => r.messageId)).toEqual(['m-2'])
  })

  it('refuse une date mal formée', async () => {
    await expect(adminCaller.admin.reminders.sentEmails({ ...range, from: 'hier' })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
  })

  it('refuse un compte gestionnaire', async () => {
    await expect(ownerCaller.admin.reminders.sentEmails(range)).rejects.toMatchObject({ code: 'FORBIDDEN' })
  })
})

describe('admin.reminders.blockedContacts', () => {
  const contacts = [
    { email: 'Jean@Bailleur.fr', blockedAt: '2026-11-10T10:00:00.000Z', senderEmail: 's@x.fr', reason: { code: 'unsubscribedViaEmail' } },
    { email: 'marie@bailleur.fr', blockedAt: '2026-11-12T10:00:00.000Z', senderEmail: 's@x.fr', reason: { code: 'hardBounce' } },
    { email: 'paul@bailleur.fr', blockedAt: '2026-09-01T10:00:00.000Z', senderEmail: 's@x.fr', reason: { code: 'unsubscribedViaMA' } },
    { email: 'etu@etudiant.fr', blockedAt: '2026-11-11T10:00:00.000Z', senderEmail: 's@x.fr', reason: { code: 'hardBounce' } },
  ]

  beforeEach(async () => {
    for (const [id, email, name] of [
      ['jean-id', 'jean@bailleur.fr', 'Jean'],
      ['marie-id', 'marie@bailleur.fr', 'Marie'],
      ['paul-id', 'paul@bailleur.fr', 'Paul'],
    ]) {
      await createUser({ id, name, email, role: 'owner' })
    }
    await createUser({ id: 'etu-id', name: 'Etu', email: 'etu@etudiant.fr', role: 'user' })
    await createOwner({ name: 'Bailleur Jean', slug: 'bailleur-jean', userId: 'jean-id' })
  })

  it('ne garde que les adresses bloquées de gestionnaires', async () => {
    stubBrevo({ contacts })

    const result = await adminCaller.admin.reminders.blockedContacts(range)

    expect(result.rows.map((r) => r.email).sort()).toEqual(['jean@bailleur.fr', 'marie@bailleur.fr'])
    expect(result.rows.find((r) => r.email === 'jean@bailleur.fr')).toMatchObject({ userName: 'Jean', ownerName: 'Bailleur Jean' })
    expect(result.summary.totalBlocked).toBe(3)
  })

  it('compte les désabonnements de la période', async () => {
    stubBrevo({ contacts })

    const result = await adminCaller.admin.reminders.blockedContacts(range)

    expect(result.summary).toEqual({ blockedInPeriod: 2, unsubscribedInPeriod: 1, totalBlocked: 3 })
  })

  it('filtre par motif', async () => {
    stubBrevo({ contacts })

    const result = await adminCaller.admin.reminders.blockedContacts({ ...range, reason: 'hardBounce' })

    expect(result.rows.map((r) => r.email)).toEqual(['marie@bailleur.fr'])
  })

  it('renvoie une erreur lisible si Brevo est indisponible', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: false, status: 503, json: async () => ({}) })),
    )

    await expect(adminCaller.admin.reminders.blockedContacts(range)).rejects.toMatchObject({ code: 'INTERNAL_SERVER_ERROR' })
  })
})
