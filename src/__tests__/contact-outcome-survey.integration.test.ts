import { eq } from 'drizzle-orm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EContactStatus } from '~/enums/contact-status'
import { EOwnerContactMode } from '~/enums/owner-contact-mode'
import { createClaimToken, verifyClaimToken } from '~/server/contacts/claim-token'
import { findOutcomeSurveyContext, runOutcomeSurveys } from '~/server/contacts/outcome-survey'
import { contactRequests } from '~/server/db/schema'
import { env } from '~/server/env'
import { DAY_MS } from '~/utils/time'
import { createAccommodation, createOwner, createUser } from './fixtures/factories'
import './helpers/setup-integration'
import { caller } from './helpers/test-caller'
import { getTestDb } from './helpers/test-db'

const { surveyEmail, notRetainedEmail } = vi.hoisted(() => ({
  surveyEmail: vi.fn().mockResolvedValue(undefined),
  notRetainedEmail: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('~/server/services/brevo', async () => {
  const actual = await vi.importActual<typeof import('~/server/services/brevo')>('~/server/services/brevo')
  return { ...actual, sendContactOutcomeSurveyEmail: surveyEmail, sendContactRequestNotRetainedEmail: notRetainedEmail }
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
  notRetainedEmail.mockClear()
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

  it('compte le délai depuis le dernier passage en « Contacté »', async () => {
    const request = await createRequest({ contactedAt: daysBefore(20), reviewedAt: daysBefore(2) })

    expect(await run()).toEqual({ sent: 0, failures: [] })

    await getTestDb()
      .update(contactRequests)
      .set({ reviewedAt: daysBefore(7) })
      .where(eq(contactRequests.id, request.id))
    expect(await run()).toEqual({ sent: 1, failures: [] })
  })

  it('sollicite une demande liée à un compte, confirmée d’office', async () => {
    await createUser({ id: 'etudiant-enquete', email: 'compte@test.fr', name: 'Camille Martin' })
    await createRequest({ userId: 'etudiant-enquete', confirmedAt: null })

    expect(await run()).toEqual({ sent: 1, failures: [] })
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

describe('findOutcomeSurveyContext', () => {
  it('décrit la demande désignée par un jeton valide', async () => {
    const request = await createRequest()

    expect(await findOutcomeSurveyContext(createClaimToken(request.id, 'outcome'))).toEqual({
      residenceName: 'Résidence Enquête',
      cityName: expect.stringMatching(/^Ville Test/),
      ownerName: 'Bailleur Enquête',
      housingObtained: null,
    })
  })

  it('restitue la réponse déjà donnée', async () => {
    const request = await createRequest({ studentHousingObtained: false, studentAnsweredAt: daysBefore(1) })

    expect(await findOutcomeSurveyContext(createClaimToken(request.id, 'outcome'))).toMatchObject({ housingObtained: false })
  })

  it('ne renvoie rien pour un jeton d’un autre usage, altéré, ou une demande disparue', async () => {
    const request = await createRequest()
    const valid = createClaimToken(request.id, 'outcome')

    expect(await findOutcomeSurveyContext(createClaimToken(request.id, 'confirm'))).toBeNull()
    expect(await findOutcomeSurveyContext(`${valid}x`)).toBeNull()

    await getTestDb().delete(contactRequests).where(eq(contactRequests.id, request.id))
    expect(await findOutcomeSurveyContext(valid)).toBeNull()
  })
})

describe('contacts.answerOutcomeSurvey', () => {
  afterEach(() => vi.useRealTimers())

  const answer = (token: string, housingObtained: boolean) => caller.contacts.answerOutcomeSurvey({ token, housingObtained })

  it('enregistre la réponse sans toucher au statut', async () => {
    const request = await createRequest()

    expect(await answer(createClaimToken(request.id, 'outcome'), true)).toEqual({ housingObtained: true })

    const saved = await reload(request.id)
    expect(saved.studentHousingObtained).toBe(true)
    expect(saved.studentAnsweredAt).toBeInstanceOf(Date)
    expect(saved.status).toBe(EContactStatus.CONTACTE)
    expect(notRetainedEmail).not.toHaveBeenCalled()
  })

  it('laisse modifier la réponse avec le même lien', async () => {
    const request = await createRequest({ studentHousingObtained: true, studentAnsweredAt: daysBefore(2) })
    const token = createClaimToken(request.id, 'outcome')

    expect(await answer(token, false)).toEqual({ housingObtained: false })

    const saved = await reload(request.id)
    expect(saved.studentHousingObtained).toBe(false)
    expect(saved.studentAnsweredAt?.getTime()).toBeGreaterThan(daysBefore(2).getTime())
    expect(saved.status).toBe(EContactStatus.CONTACTE)
    expect(notRetainedEmail).not.toHaveBeenCalled()
  })

  it('enregistre la réponse d’une demande anonymisée entre-temps', async () => {
    const request = await createRequest({ email: null, firstname: null, lastname: null, anonymizedAt: daysBefore(1) })

    await answer(createClaimToken(request.id, 'outcome'), true)

    expect((await reload(request.id)).studentHousingObtained).toBe(true)
  })

  it('refuse un jeton d’un autre usage ou altéré', async () => {
    const request = await createRequest()
    const valid = createClaimToken(request.id, 'outcome')

    for (const token of [createClaimToken(request.id, 'confirm'), createClaimToken(request.id, 'claim'), `${valid}x`, 'nimporte-quoi']) {
      await expect(answer(token, true)).rejects.toMatchObject({ code: 'BAD_REQUEST', message: "Ce lien n'est plus valide." })
    }
    expect((await reload(request.id)).studentHousingObtained).toBeNull()
  })

  it('refuse un jeton expiré', async () => {
    const request = await createRequest()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(Date.now() - 31 * DAY_MS))
    const token = createClaimToken(request.id, 'outcome')
    vi.useRealTimers()

    await expect(answer(token, true)).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    expect((await reload(request.id)).studentHousingObtained).toBeNull()
  })

  it('répond NOT_FOUND quand la demande a disparu', async () => {
    const request = await createRequest()
    await getTestDb().delete(contactRequests).where(eq(contactRequests.id, request.id))

    await expect(answer(createClaimToken(request.id, 'outcome'), true)).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'Demande introuvable',
    })
  })
})
