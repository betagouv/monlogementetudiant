import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { EContactStatus } from '~/enums/contact-status'
import { EOwnerContactMode } from '~/enums/owner-contact-mode'
import { verifyClaimToken } from '~/server/contacts/claim-token'
import { runOutcomeSurveys } from '~/server/contacts/outcome-survey'
import { contactRequests } from '~/server/db/schema'
import { env } from '~/server/env'
import { DAY_MS } from '~/utils/time'
import { createAccommodation, createOwner } from './fixtures/factories'
import './helpers/setup-integration'
import { getTestDb } from './helpers/test-db'

const { surveyEmail } = vi.hoisted(() => ({ surveyEmail: vi.fn().mockResolvedValue(undefined) }))

vi.mock('~/server/services/brevo', async () => {
  const actual = await vi.importActual<typeof import('~/server/services/brevo')>('~/server/services/brevo')
  return { ...actual, sendContactOutcomeSurveyEmail: surveyEmail }
})

const NOW = new Date('2026-10-15T07:00:00Z')
const daysBefore = (days: number) => new Date(NOW.getTime() - days * DAY_MS)

let accommodationId: number
let counter = 0

const createRequest = async (overrides: Partial<typeof contactRequests.$inferInsert> = {}) => {
  counter += 1
  const [row] = await getTestDb()
    .insert(contactRequests)
    .values({
      accommodationId,
      firstname: 'Camille',
      lastname: 'Martin',
      email: `etudiant-${counter}@test.fr`,
      status: EContactStatus.CONTACTE,
      confirmedAt: daysBefore(12),
      contactedAt: daysBefore(8),
      createdAt: daysBefore(12),
      ...overrides,
    })
    .returning()
  return row
}

const reload = async (id: string) => {
  const [row] = await getTestDb().select().from(contactRequests).where(eq(contactRequests.id, id))
  return row
}

const run = (options: Parameters<typeof runOutcomeSurveys>[0] = {}) =>
  runOutcomeSurveys({ now: NOW, sendOutsideProduction: true, ...options })

beforeEach(async () => {
  surveyEmail.mockReset()
  surveyEmail.mockResolvedValue(undefined)
  const owner = await createOwner({ name: 'Bailleur Enquête', slug: 'bailleur-enquete', contactMode: EOwnerContactMode.CONTACTS })
  const accommodation = await createAccommodation({ name: 'Résidence Enquête', slug: 'residence-enquete', ownerId: owner.id })
  accommodationId = accommodation.id
})

describe('runOutcomeSurveys', () => {
  it('envoie une seule fois l’enquête 7 jours après le passage en « Contacté »', async () => {
    const request = await createRequest()

    expect(await run()).toEqual({ sent: 1, failures: [] })

    expect(surveyEmail).toHaveBeenCalledTimes(1)
    const [email, params, options] = surveyEmail.mock.calls[0]
    expect(email).toBe(request.email)
    expect(params).toMatchObject({
      residenceName: 'Résidence Enquête',
      cityName: expect.stringMatching(/^Ville Test/),
      ownerName: 'Bailleur Enquête',
    })
    expect(options).toEqual({ force: true })

    const url = new URL(params.url)
    expect(`${url.origin}${url.pathname}`).toBe(`${env.BASE_URL}/demande-de-contact/logement-obtenu`)
    expect(verifyClaimToken(url.searchParams.get('jeton') ?? '', 'outcome')).toBe(request.id)

    expect((await reload(request.id)).outcomeSurveySentAt).toEqual(NOW)

    surveyEmail.mockClear()
    expect(await run()).toEqual({ sent: 0, failures: [] })
    expect(surveyEmail).not.toHaveBeenCalled()
  })

  it.each([
    ['contactée depuis moins de 7 jours', { contactedAt: daysBefore(6) }],
    ['passée en logement attribué', { status: EContactStatus.LOGEMENT_ATTRIBUE }],
    ['passée en non retenu', { status: EContactStatus.NON_RETENU }],
    ['revenue à contacter', { status: EContactStatus.A_CONTACTER }],
    ['jamais confirmée', { confirmedAt: null }],
    ['anonymisée', { anonymizedAt: daysBefore(1) }],
    ['sans e-mail', { email: null }],
    ['déjà sollicitée', { outcomeSurveySentAt: daysBefore(1) }],
  ])('ignore une demande %s', async (_label, overrides) => {
    await createRequest(overrides)

    expect(await run()).toEqual({ sent: 0, failures: [] })
    expect(surveyEmail).not.toHaveBeenCalled()
  })

  it('laisse éligible une demande dont l’envoi a échoué', async () => {
    const first = await createRequest({ contactedAt: daysBefore(10) })
    const second = await createRequest({ contactedAt: daysBefore(9) })
    surveyEmail.mockRejectedValueOnce(new Error('Brevo indisponible'))

    const result = await run()

    expect(result.sent).toBe(1)
    expect(result.failures).toHaveLength(1)
    expect(result.failures[0]).not.toContain(first.email)
    expect((await reload(first.id)).outcomeSurveySentAt).toBeNull()
    expect((await reload(second.id)).outcomeSurveySentAt).toEqual(NOW)
  })

  it('ne fait rien en simulation', async () => {
    const request = await createRequest()

    expect(await run({ dryRun: true })).toEqual({ sent: 0, failures: [] })
    expect(surveyEmail).not.toHaveBeenCalled()
    expect((await reload(request.id)).outcomeSurveySentAt).toBeNull()
  })
})
