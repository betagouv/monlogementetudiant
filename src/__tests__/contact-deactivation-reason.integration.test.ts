import { eq } from 'drizzle-orm'
import { describe, expect, it, vi } from 'vitest'
import { EContactDeactivationReason } from '~/enums/contact-deactivation-reason'
import { getContactDeactivationReasonStats } from '~/server/admin-metrics/contact-deactivation-reasons'
import { notifyContactModeDeactivated } from '~/server/bailleur/application-notifications'
import { CONTACT_DEACTIVATION_REASON_PATH, findContactDeactivationReason } from '~/server/bailleur/contact-deactivation-reason'
import {
  createContactDeactivationReasonToken,
  verifyContactDeactivationReasonToken,
} from '~/server/bailleur/contact-deactivation-reason-token'
import { ownerContactDeactivationReasons, user } from '~/server/db/schema'
import { env } from '~/server/env'
import { createOwner, createUser } from './fixtures/factories'
import './helpers/setup-integration'
import { adminCaller, caller } from './helpers/test-caller'
import { getTestDb } from './helpers/test-db'

const { deactivatedEmail } = vi.hoisted(() => ({ deactivatedEmail: vi.fn().mockResolvedValue(undefined) }))

vi.mock('~/server/services/brevo', async () => {
  const actual = await vi.importActual<typeof import('~/server/services/brevo')>('~/server/services/brevo')
  return { ...actual, sendContactModeDeactivatedEmail: deactivatedEmail }
})

const DEACTIVATED_AT = new Date('2026-12-01T10:00:00Z')

const createAdministrator = (id: string, ownerId: number) =>
  createUser({ id, role: 'owner', ownerId, bailleurRole: 'administrator', bailleurPermissions: [] })
const reasonsOf = (ownerId: number) =>
  getTestDb().select().from(ownerContactDeactivationReasons).where(eq(ownerContactDeactivationReasons.ownerId, ownerId))
const tokenFor = (ownerId: number, userId: string, deactivatedAt = DEACTIVATED_AT) =>
  createContactDeactivationReasonToken({ ownerId, userId, deactivatedAt })

describe('e-mail de désactivation du parcours contact', () => {
  it('joint à chaque administrateur ses trois liens de réponse', async () => {
    deactivatedEmail.mockClear()
    const owner = await createOwner()
    await createAdministrator('cdr-mail-1', owner.id)
    await createAdministrator('cdr-mail-2', owner.id)

    await notifyContactModeDeactivated({ owner: { id: owner.id, name: owner.name } })

    expect(deactivatedEmail).toHaveBeenCalledTimes(2)
    const grants = deactivatedEmail.mock.calls.map(([email, params]) => {
      const url = new URL(params.tooManyRequestsUrl)
      expect(`${url.origin}${url.pathname}`).toBe(`${env.BASE_URL}${CONTACT_DEACTIVATION_REASON_PATH}`)
      expect(url.searchParams.get('reponse')).toBe(EContactDeactivationReason.TOO_MANY_REQUESTS)
      expect(new URL(params.noAvailabilityUrl).searchParams.get('reponse')).toBe(EContactDeactivationReason.NO_AVAILABILITY)
      expect(new URL(params.otherChannelUrl).searchParams.get('reponse')).toBe(EContactDeactivationReason.OTHER_CHANNEL)
      const grant = verifyContactDeactivationReasonToken(url.searchParams.get('jeton') ?? '')
      expect(email).toBe(`${grant?.userId}@test.com`)
      return grant
    })
    expect(grants.map((grant) => grant?.userId).sort()).toEqual(['cdr-mail-1', 'cdr-mail-2'])
    expect(grants.every((grant) => grant?.ownerId === owner.id)).toBe(true)
    expect(grants[0]?.deactivatedAt).toEqual(grants[1]?.deactivatedAt)
  })
})

describe('contacts.answerDeactivationReason', () => {
  it('enregistre le motif sans connexion', async () => {
    const owner = await createOwner()
    await createAdministrator('cdr-1', owner.id)

    const result = await caller.contacts.answerDeactivationReason({
      token: tokenFor(owner.id, 'cdr-1'),
      reason: EContactDeactivationReason.NO_AVAILABILITY,
    })

    expect(result).toEqual({ reason: EContactDeactivationReason.NO_AVAILABILITY })
    const rows = await reasonsOf(owner.id)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ userId: 'cdr-1', reason: EContactDeactivationReason.NO_AVAILABILITY, deactivatedAt: DEACTIVATED_AT })
  })

  it('remplace la réponse quand le même destinataire clique sur un autre lien', async () => {
    const owner = await createOwner()
    await createAdministrator('cdr-2', owner.id)
    const token = tokenFor(owner.id, 'cdr-2')

    await caller.contacts.answerDeactivationReason({ token, reason: EContactDeactivationReason.NO_AVAILABILITY })
    await caller.contacts.answerDeactivationReason({ token, reason: EContactDeactivationReason.OTHER_CHANNEL })

    const rows = await reasonsOf(owner.id)
    expect(rows).toHaveLength(1)
    expect(rows[0]?.reason).toBe(EContactDeactivationReason.OTHER_CHANNEL)
  })

  it('garde une réponse par administrateur et par désactivation', async () => {
    const owner = await createOwner()
    await createAdministrator('cdr-3', owner.id)
    await createAdministrator('cdr-4', owner.id)

    await caller.contacts.answerDeactivationReason({
      token: tokenFor(owner.id, 'cdr-3'),
      reason: EContactDeactivationReason.NO_AVAILABILITY,
    })
    await caller.contacts.answerDeactivationReason({
      token: tokenFor(owner.id, 'cdr-4'),
      reason: EContactDeactivationReason.TOO_MANY_REQUESTS,
    })
    await caller.contacts.answerDeactivationReason({
      token: tokenFor(owner.id, 'cdr-3', new Date('2026-12-20T10:00:00Z')),
      reason: EContactDeactivationReason.OTHER_CHANNEL,
    })

    expect(await reasonsOf(owner.id)).toHaveLength(3)
  })

  it('refuse un jeton invalide', async () => {
    const owner = await createOwner()
    await createAdministrator('cdr-5', owner.id)

    await expect(
      caller.contacts.answerDeactivationReason({
        token: `${tokenFor(owner.id, 'cdr-5')}x`,
        reason: EContactDeactivationReason.NO_AVAILABILITY,
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST', message: "Ce lien n'est plus valide." })
    expect(await reasonsOf(owner.id)).toHaveLength(0)
  })

  it('répond introuvable quand le destinataire n’est plus rattaché au bailleur', async () => {
    const owner = await createOwner()
    const other = await createOwner({ name: 'Autre bailleur', slug: 'autre-bailleur' })
    await createAdministrator('cdr-6', other.id)

    await expect(
      caller.contacts.answerDeactivationReason({
        token: tokenFor(owner.id, 'cdr-6'),
        reason: EContactDeactivationReason.NO_AVAILABILITY,
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(await findContactDeactivationReason(tokenFor(owner.id, 'cdr-6'))).toBeNull()
  })

  it('conserve le motif, sans lien avec le compte, après suppression du compte', async () => {
    const owner = await createOwner()
    await createAdministrator('cdr-7', owner.id)
    await caller.contacts.answerDeactivationReason({
      token: tokenFor(owner.id, 'cdr-7'),
      reason: EContactDeactivationReason.TOO_MANY_REQUESTS,
    })

    await getTestDb().delete(user).where(eq(user.id, 'cdr-7'))

    const rows = await reasonsOf(owner.id)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ userId: null, reason: EContactDeactivationReason.TOO_MANY_REQUESTS })
  })
})

describe('findContactDeactivationReason', () => {
  it('renvoie le bailleur et le motif déjà donné, null sans réponse', async () => {
    const owner = await createOwner()
    await createAdministrator('cdr-8', owner.id)
    const token = tokenFor(owner.id, 'cdr-8')

    expect(await findContactDeactivationReason(token)).toEqual({ ownerName: owner.name, reason: null })
    await caller.contacts.answerDeactivationReason({ token, reason: EContactDeactivationReason.OTHER_CHANNEL })
    expect(await findContactDeactivationReason(token)).toEqual({ ownerName: owner.name, reason: EContactDeactivationReason.OTHER_CHANNEL })
    expect(await findContactDeactivationReason('invalide')).toBeNull()
  })
})

describe('statistiques admin : motifs de désactivation', () => {
  const RANGE = { from: '2026-09', to: '2026-10' }
  const inRange = new Date('2026-10-10T10:00:00Z')
  const outOfRange = new Date('2026-07-10T10:00:00Z')

  it('répartit les réponses de la période par motif', async () => {
    const ownerA = await createOwner()
    const ownerB = await createOwner({ name: 'Autre bailleur', slug: 'autre-bailleur' })
    const insert = (values: Partial<typeof ownerContactDeactivationReasons.$inferInsert> & { reason: EContactDeactivationReason }) =>
      getTestDb()
        .insert(ownerContactDeactivationReasons)
        .values({ ownerId: ownerA.id, deactivatedAt: inRange, answeredAt: inRange, ...values })

    await insert({ reason: EContactDeactivationReason.NO_AVAILABILITY })
    await insert({ reason: EContactDeactivationReason.NO_AVAILABILITY, ownerId: ownerB.id })
    await insert({ reason: EContactDeactivationReason.TOO_MANY_REQUESTS })
    await insert({ reason: EContactDeactivationReason.OTHER_CHANNEL, answeredAt: outOfRange })

    expect(await getContactDeactivationReasonStats(RANGE)).toEqual({
      answered: 3,
      owners: 2,
      noAvailability: 2,
      tooManyRequests: 1,
      otherChannel: 0,
    })
  })

  it('est réservé aux administrateurs', async () => {
    await expect(caller.admin.metrics.contactDeactivationReasons({ range: RANGE })).rejects.toMatchObject({ code: 'UNAUTHORIZED' })
    expect(await adminCaller.admin.metrics.contactDeactivationReasons({ range: RANGE })).toMatchObject({ answered: expect.any(Number) })
  })
})
