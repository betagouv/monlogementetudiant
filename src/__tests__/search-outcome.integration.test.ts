import { eq } from 'drizzle-orm'
import { describe, expect, it, vi } from 'vitest'
import { EContactStatus } from '~/enums/contact-status'
import { ESearchOutcomeAnswer, ESearchOutcomeSource } from '~/enums/search-outcome'
import { getSearchOutcomeStats } from '~/server/admin-metrics/search-outcomes'
import { contactRequests, studentAlerts, studentSearchOutcomes, user } from '~/server/db/schema'
import { env } from '~/server/env'
import { expireStaleAlerts, sendExpiryReminders } from '~/server/services/alert-expiration'
import { buildSearchOutcomeUrls, findSearchOutcome, SEARCH_OUTCOME_PATH } from '~/server/student/search-outcome'
import { createSearchOutcomeToken, verifySearchOutcomeToken } from '~/server/student/search-outcome-token'
import { collectStudentData } from '~/server/users/export-data'
import { DAY_MS } from '~/utils/time'
import { createAccommodation, createAlert, createOwner, createUser } from './fixtures/factories'
import './helpers/setup-integration'
import { adminCaller, caller } from './helpers/test-caller'
import { getTestDb } from './helpers/test-db'

const { reminderEmail, deactivationEmail } = vi.hoisted(() => ({
  reminderEmail: vi.fn().mockResolvedValue(undefined),
  deactivationEmail: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('~/server/services/brevo', async () => {
  const actual = await vi.importActual<typeof import('~/server/services/brevo')>('~/server/services/brevo')
  return { ...actual, sendAlertExpiryReminderEmail: reminderEmail, sendAlertDeactivationEmail: deactivationEmail }
})

const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS)
const outcomesOf = (userId: string) => getTestDb().select().from(studentSearchOutcomes).where(eq(studentSearchOutcomes.userId, userId))
const tokenFor = (userId: string, source = ESearchOutcomeSource.EXPIRY_REMINDER) => createSearchOutcomeToken(userId, source)

describe('liens de réponse dans les e-mails d’alerte', () => {
  it('construit un lien par réponse, vers la page publique', () => {
    const urls = buildSearchOutcomeUrls('user-1', ESearchOutcomeSource.EXPIRY_REMINDER)
    expect(Object.keys(urls).sort()).toEqual(['foundElsewhereUrl', 'foundViaMleUrl', 'noLongerSearchingUrl', 'stillSearchingUrl'])

    const url = new URL(urls.foundElsewhereUrl)
    expect(`${url.origin}${url.pathname}`).toBe(`${env.BASE_URL}${SEARCH_OUTCOME_PATH}`)
    expect(url.searchParams.get('reponse')).toBe(ESearchOutcomeAnswer.FOUND_ELSEWHERE)
    expect(verifySearchOutcomeToken(url.searchParams.get('jeton') ?? '')).toEqual({
      userId: 'user-1',
      source: ESearchOutcomeSource.EXPIRY_REMINDER,
    })
  })

  it('joint les quatre liens à la relance d’expiration', async () => {
    reminderEmail.mockClear()
    await createAlert({ userId: 'so-mail-1', maxPrice: 500, receiveNotifications: true, renewedAt: daysAgo(91) })

    await sendExpiryReminders()

    const params = reminderEmail.mock.calls[0]?.[1]
    expect(new URL(params.stillSearchingUrl).searchParams.get('reponse')).toBe(ESearchOutcomeAnswer.STILL_SEARCHING)
    expect(verifySearchOutcomeToken(new URL(params.foundViaMleUrl).searchParams.get('jeton') ?? '')).toEqual({
      userId: 'so-mail-1',
      source: ESearchOutcomeSource.EXPIRY_REMINDER,
    })
  })

  it('joint les quatre liens à l’e-mail de désactivation', async () => {
    deactivationEmail.mockClear()
    await createAlert({
      userId: 'so-mail-2',
      maxPrice: 500,
      receiveNotifications: true,
      renewedAt: daysAgo(100),
      expiryReminderSentAt: daysAgo(8),
    })

    await expireStaleAlerts()

    const params = deactivationEmail.mock.calls[0]?.[1]
    expect(new URL(params.noLongerSearchingUrl).searchParams.get('reponse')).toBe(ESearchOutcomeAnswer.NO_LONGER_SEARCHING)
    expect(verifySearchOutcomeToken(new URL(params.foundElsewhereUrl).searchParams.get('jeton') ?? '')).toEqual({
      userId: 'so-mail-2',
      source: ESearchOutcomeSource.DEACTIVATION,
    })
  })
})

describe('envoi hors production', () => {
  it('ne force rien par défaut', async () => {
    reminderEmail.mockClear()
    deactivationEmail.mockClear()
    await createAlert({ userId: 'so-force-1', maxPrice: 500, receiveNotifications: true, renewedAt: daysAgo(91) })
    await createAlert({
      userId: 'so-force-2',
      maxPrice: 500,
      receiveNotifications: true,
      renewedAt: daysAgo(100),
      expiryReminderSentAt: daysAgo(8),
    })

    await sendExpiryReminders()
    await expireStaleAlerts()

    expect(reminderEmail.mock.calls[0]?.[2]).toEqual({ force: undefined })
    expect(deactivationEmail.mock.calls[0]?.[2]).toEqual({ force: undefined })
  })

  it('force l’envoi des deux e-mails quand on le demande', async () => {
    reminderEmail.mockClear()
    deactivationEmail.mockClear()
    await createAlert({ userId: 'so-force-3', maxPrice: 500, receiveNotifications: true, renewedAt: daysAgo(91) })
    await createAlert({
      userId: 'so-force-4',
      maxPrice: 500,
      receiveNotifications: true,
      renewedAt: daysAgo(100),
      expiryReminderSentAt: daysAgo(8),
    })

    await sendExpiryReminders({ sendOutsideProduction: true })
    await expireStaleAlerts({ sendOutsideProduction: true })

    expect(reminderEmail.mock.calls[0]?.[2]).toEqual({ force: true })
    expect(deactivationEmail.mock.calls[0]?.[2]).toEqual({ force: true })
  })
})

describe('alerts.answerSearchOutcome', () => {
  it('enregistre la réponse sans connexion', async () => {
    await createUser({ id: 'so-1' })

    const result = await caller.alerts.answerSearchOutcome({ token: tokenFor('so-1'), answer: ESearchOutcomeAnswer.FOUND_VIA_MLE })

    expect(result).toEqual({ answer: ESearchOutcomeAnswer.FOUND_VIA_MLE })
    const rows = await outcomesOf('so-1')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ answer: ESearchOutcomeAnswer.FOUND_VIA_MLE, source: ESearchOutcomeSource.EXPIRY_REMINDER })
    expect(rows[0]?.answeredAt).toBeInstanceOf(Date)
  })

  it('ne garde qu’une réponse par étudiant quand il répond aux deux e-mails', async () => {
    await createUser({ id: 'so-2' })

    await caller.alerts.answerSearchOutcome({ token: tokenFor('so-2'), answer: ESearchOutcomeAnswer.STILL_SEARCHING })
    await caller.alerts.answerSearchOutcome({
      token: tokenFor('so-2', ESearchOutcomeSource.DEACTIVATION),
      answer: ESearchOutcomeAnswer.FOUND_ELSEWHERE,
    })

    const rows = await outcomesOf('so-2')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ answer: ESearchOutcomeAnswer.FOUND_ELSEWHERE, source: ESearchOutcomeSource.DEACTIVATION })
  })

  it('ne touche pas aux alertes de l’étudiant', async () => {
    const alert = await createAlert({ userId: 'so-3', maxPrice: 500, receiveNotifications: true })

    await caller.alerts.answerSearchOutcome({ token: tokenFor('so-3'), answer: ESearchOutcomeAnswer.NO_LONGER_SEARCHING })

    const [reloaded] = await getTestDb().select().from(studentAlerts).where(eq(studentAlerts.id, alert.id))
    expect(reloaded).toMatchObject({ receiveNotifications: true, expiredAt: null })
  })

  it('refuse un jeton invalide', async () => {
    await createUser({ id: 'so-4' })
    await expect(
      caller.alerts.answerSearchOutcome({ token: `${tokenFor('so-4')}x`, answer: ESearchOutcomeAnswer.FOUND_VIA_MLE }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST', message: "Ce lien n'est plus valide." })
    expect(await outcomesOf('so-4')).toHaveLength(0)
  })

  it('répond introuvable quand le compte n’existe plus', async () => {
    await expect(
      caller.alerts.answerSearchOutcome({ token: tokenFor('so-inconnu'), answer: ESearchOutcomeAnswer.FOUND_VIA_MLE }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', message: 'Compte introuvable' })
  })

  it('conserve la réponse, sans lien avec l’étudiant, après suppression du compte', async () => {
    await createUser({ id: 'so-5' })
    await caller.alerts.answerSearchOutcome({ token: tokenFor('so-5'), answer: ESearchOutcomeAnswer.FOUND_VIA_MLE })
    const before = await getTestDb().select().from(studentSearchOutcomes)

    await getTestDb().delete(user).where(eq(user.id, 'so-5'))

    const after = await getTestDb().select().from(studentSearchOutcomes)
    expect(after).toHaveLength(before.length)
    expect(await outcomesOf('so-5')).toHaveLength(0)
  })
})

describe('findSearchOutcome', () => {
  it('renvoie la réponse déjà donnée, null sans réponse, et rien pour un lien invalide', async () => {
    await createUser({ id: 'so-6' })
    const token = tokenFor('so-6')

    expect(await findSearchOutcome(token)).toEqual({ answer: null })
    await caller.alerts.answerSearchOutcome({ token, answer: ESearchOutcomeAnswer.STILL_SEARCHING })
    expect(await findSearchOutcome(token)).toEqual({ answer: ESearchOutcomeAnswer.STILL_SEARCHING })

    expect(await findSearchOutcome(`${token}x`)).toBeNull()
    expect(await findSearchOutcome(tokenFor('so-inconnu'))).toBeNull()
  })
})

describe('export des données personnelles', () => {
  it('contient la réponse sur l’issue de la recherche', async () => {
    await createUser({ id: 'so-7' })
    expect((await collectStudentData('so-7'))?.issueDeRecherche).toBeNull()

    await caller.alerts.answerSearchOutcome({ token: tokenFor('so-7'), answer: ESearchOutcomeAnswer.FOUND_ELSEWHERE })

    expect((await collectStudentData('so-7'))?.issueDeRecherche).toMatchObject({ reponse: ESearchOutcomeAnswer.FOUND_ELSEWHERE })
  })
})

describe('statistiques admin : issue de la recherche', () => {
  const RANGE = { from: '2026-09', to: '2026-10' }
  const inRange = new Date('2026-10-10T10:00:00Z')
  const outOfRange = new Date('2026-07-10T10:00:00Z')

  const insertOutcome = (values: Partial<typeof studentSearchOutcomes.$inferInsert> & { answer: ESearchOutcomeAnswer }) =>
    getTestDb()
      .insert(studentSearchOutcomes)
      .values({ source: ESearchOutcomeSource.EXPIRY_REMINDER, answeredAt: inRange, ...values })

  it('répartit les réponses et ne compte qu’une fois un étudiant qui a trouvé via MLE', async () => {
    const owner = await createOwner()
    const accommodation = await createAccommodation({ ownerId: owner.id })
    for (const id of ['st-1', 'st-2', 'st-3', 'st-4', 'st-5']) await createUser({ id })

    await insertOutcome({ userId: 'st-1', answer: ESearchOutcomeAnswer.FOUND_VIA_MLE })
    await insertOutcome({ userId: 'st-2', answer: ESearchOutcomeAnswer.FOUND_VIA_MLE, source: ESearchOutcomeSource.DEACTIVATION })
    await insertOutcome({ userId: 'st-3', answer: ESearchOutcomeAnswer.FOUND_ELSEWHERE })
    await insertOutcome({ userId: 'st-4', answer: ESearchOutcomeAnswer.STILL_SEARCHING })
    await insertOutcome({ userId: null, answer: ESearchOutcomeAnswer.NO_LONGER_SEARCHING })
    await insertOutcome({ userId: 'st-5', answer: ESearchOutcomeAnswer.FOUND_VIA_MLE, answeredAt: outOfRange })

    const request = (values: Partial<typeof contactRequests.$inferInsert>) =>
      getTestDb()
        .insert(contactRequests)
        .values({
          accommodationId: accommodation.id,
          status: EContactStatus.CONTACTE,
          confirmedAt: outOfRange,
          contactedAt: outOfRange,
          outcomeSurveySentAt: inRange,
          ...values,
        })
    await request({ userId: 'st-1', studentHousingObtained: true, studentAnsweredAt: inRange })
    await request({ userId: 'st-3', studentHousingObtained: true, studentAnsweredAt: inRange })
    await request({ email: 'visiteur@test.fr', studentHousingObtained: true, studentAnsweredAt: inRange })
    await request({ userId: 'st-4', studentHousingObtained: false, studentAnsweredAt: inRange })
    await request({ userId: 'st-2' })
    await request({ userId: 'st-5', outcomeSurveySentAt: outOfRange, studentHousingObtained: true, studentAnsweredAt: outOfRange })

    const stats = await getSearchOutcomeStats(RANGE)

    expect(stats.alertEmails).toEqual({
      answered: 5,
      foundViaMle: 2,
      foundElsewhere: 1,
      stillSearching: 1,
      noLongerSearching: 1,
      fromExpiryReminder: 4,
      fromDeactivation: 1,
    })
    expect(stats.contactSurvey).toEqual({ sent: 5, answered: 4, yes: 3, no: 1 })
    expect(stats.studentsHousedViaMle).toBe(4)
  })

  it('est réservé aux administrateurs', async () => {
    await expect(caller.admin.metrics.searchOutcomes({ range: RANGE })).rejects.toMatchObject({ code: 'UNAUTHORIZED' })
    expect(await adminCaller.admin.metrics.searchOutcomes({ range: RANGE })).toMatchObject({ studentsHousedViaMle: expect.any(Number) })
  })
})
