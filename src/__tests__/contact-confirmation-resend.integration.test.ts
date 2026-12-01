import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { contactRequests } from '~/server/db/schema'
import { createAccommodation, createOwner, createUser } from './fixtures/factories'
import './helpers/setup-integration'
import { getTestDb } from './helpers/test-db'

const sendConfirmationEmail = vi.hoisted(() => vi.fn(async () => undefined))
vi.mock('~/server/services/brevo', async (importOriginal) => ({
  ...(await importOriginal<typeof import('~/server/services/brevo')>()),
  sendContactRequestConfirmationEmail: sendConfirmationEmail,
}))

const { resendContactConfirmation } = await import('~/server/contacts/resend-confirmation')
const { verifyClaimToken } = await import('~/server/contacts/claim-token')

const DAY_MS = 86_400_000

async function guestRequest(overrides: Partial<typeof contactRequests.$inferInsert> = {}) {
  const owner = await createOwner({ name: 'Bailleur Relance', slug: `bailleur-relance-${Math.random().toString(36).slice(2, 8)}` })
  const accommodation = await createAccommodation({ ownerId: owner.id, name: 'Résidence Relance' })
  const [request] = await getTestDb()
    .insert(contactRequests)
    .values({ accommodationId: accommodation.id, email: 'visiteur@example.fr', firstname: 'Lou', ...overrides })
    .returning()
  return request!
}

beforeEach(() => {
  sendConfirmationEmail.mockClear()
})

describe('renvoi du lien de confirmation d’une demande visiteur', () => {
  it('envoie un lien neuf, valide, à l’adresse de la demande', async () => {
    const request = await guestRequest()

    expect(await resendContactConfirmation(request.id, 'ip-a')).toBe('sent')

    expect(sendConfirmationEmail).toHaveBeenCalledOnce()
    const [email, params] = sendConfirmationEmail.mock.calls[0] as unknown as [string, { url: string; accommodationName: string }]
    expect(email).toBe('visiteur@example.fr')
    expect(params.accommodationName).toBe('Résidence Relance')
    const token = new URL(params.url).searchParams.get('token')!
    expect(verifyClaimToken(token, 'confirm')).toBe(request.id)
  })

  it('n’envoie rien pour une demande déjà confirmée ou rattachée à un compte', async () => {
    const confirmed = await guestRequest({ confirmedAt: new Date() })
    expect(await resendContactConfirmation(confirmed.id, 'ip-a')).toBe('confirmed')

    await createUser({ id: 'etudiant-relance', email: 'etudiant-relance@example.fr' })
    const linked = await guestRequest({ email: 'etudiant-relance@example.fr', userId: 'etudiant-relance' })
    expect(await resendContactConfirmation(linked.id, 'ip-a')).toBe('confirmed')

    expect(sendConfirmationEmail).not.toHaveBeenCalled()
  })

  it('signale une demande disparue ou sortie de la fenêtre de rétention', async () => {
    expect(await resendContactConfirmation('6f1c1d1e-0000-4000-8000-000000000000', 'ip-a')).toBe('gone')

    const old = await guestRequest({ createdAt: new Date(Date.now() - 31 * DAY_MS) })
    expect(await resendContactConfirmation(old.id, 'ip-a')).toBe('gone')

    expect(sendConfirmationEmail).not.toHaveBeenCalled()
  })

  it('plafonne les renvois à 3 par heure pour une même adresse', async () => {
    const request = await guestRequest()
    for (let i = 0; i < 4; i++) expect(await resendContactConfirmation(request.id, `ip-${i}`)).toBe('sent')

    expect(sendConfirmationEmail).toHaveBeenCalledTimes(3)
    const [row] = await getTestDb().select().from(contactRequests).where(eq(contactRequests.id, request.id))
    expect(row?.confirmedAt).toBeNull()
  })
})
