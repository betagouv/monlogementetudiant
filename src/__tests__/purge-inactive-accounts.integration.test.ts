import { eq, sql } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { user } from '~/server/db/schema'
import { purgeInactiveAccounts } from '~/server/users/purge-inactive'
import { createUser } from './fixtures/factories'
import './helpers/setup-integration'
import { getTestDb } from './helpers/test-db'

const mockedEnv = vi.hoisted(() => ({}) as Record<string, unknown>)
vi.mock('~/server/env', async (importOriginal) => {
  const actual = await importOriginal<typeof import('~/server/env')>()
  Object.assign(mockedEnv, actual.env, { NEXT_PUBLIC_APP_ENV: 'production' })
  return { env: mockedEnv }
})

const deleteBrevoContact = vi.hoisted(() => vi.fn())
const sendStudentAccountDeletedEmail = vi.hoisted(() => vi.fn())
const sendStudentAccountDeletionWarningEmail = vi.hoisted(() => vi.fn())
vi.mock('~/server/services/brevo', async () => {
  const actual = await vi.importActual<typeof import('~/server/services/brevo')>('~/server/services/brevo')
  return {
    ...actual,
    deleteBrevoContact: (...args: unknown[]) => deleteBrevoContact(...args),
    sendStudentAccountDeletedEmail: (...args: unknown[]) => sendStudentAccountDeletedEmail(...args),
    sendStudentAccountDeletionWarningEmail: (...args: unknown[]) => sendStudentAccountDeletionWarningEmail(...args),
  }
})

const ageLastActivity = (id: string, months: number) =>
  getTestDb()
    .update(user)
    .set({ lastActiveAt: sql`now() - ${`${months} months`}::interval` })
    .where(eq(user.id, id))

const warnDaysAgo = (id: string, days: number) =>
  getTestDb()
    .update(user)
    .set({ inactivityWarningSentAt: sql`now() - ${`${days} days`}::interval` })
    .where(eq(user.id, id))

const findUser = (id: string) => getTestDb().query.user.findFirst({ where: eq(user.id, id) })

beforeEach(() => {
  for (const mock of [deleteBrevoContact, sendStudentAccountDeletedEmail, sendStudentAccountDeletionWarningEmail]) {
    mock.mockReset()
    mock.mockResolvedValue(undefined)
  }
  mockedEnv.NEXT_PUBLIC_APP_ENV = 'production'
})

describe('purgeInactiveAccounts — préavis', () => {
  it('prévient par e-mail un compte étudiant à 23 mois et demi d’inactivité', async () => {
    await createUser({ id: 'soon-dormant', email: 'soon@test.com', role: 'user' })
    await getTestDb()
      .update(user)
      .set({ lastActiveAt: sql`now() - interval '24 months' + interval '15 days'` })
      .where(eq(user.id, 'soon-dormant'))

    const result = await purgeInactiveAccounts()

    expect(result).toEqual({ warned: 1, purged: 0 })
    expect(sendStudentAccountDeletionWarningEmail).toHaveBeenCalledWith('soon@test.com', expect.any(Date))
    expect((await findUser('soon-dormant'))?.inactivityWarningSentAt).toBeInstanceOf(Date)
  })

  it('ne prévient pas deux fois le même compte', async () => {
    await createUser({ id: 'already-warned', role: 'user' })
    await ageLastActivity('already-warned', 24)
    await warnDaysAgo('already-warned', 5)

    const result = await purgeInactiveAccounts()

    expect(result).toEqual({ warned: 0, purged: 0 })
    expect(sendStudentAccountDeletionWarningEmail).not.toHaveBeenCalled()
  })

  it('ne prévient pas un compte encore actif', async () => {
    await createUser({ id: 'active', role: 'user' })
    await ageLastActivity('active', 20)

    expect(await purgeInactiveAccounts()).toEqual({ warned: 0, purged: 0 })
  })

  it('retentera le lendemain si l’envoi du préavis échoue', async () => {
    await createUser({ id: 'warning-fails', role: 'user' })
    await ageLastActivity('warning-fails', 24)
    sendStudentAccountDeletionWarningEmail.mockRejectedValueOnce(new Error('Brevo indisponible'))

    expect(await purgeInactiveAccounts()).toEqual({ warned: 0, purged: 0 })
    expect((await findUser('warning-fails'))?.inactivityWarningSentAt).toBeNull()
  })
})

describe('purgeInactiveAccounts — suppression', () => {
  it('supprime un compte prévenu depuis plus de 30 jours et lui confirme la suppression', async () => {
    await createUser({ id: 'dormant-student', email: 'dormant@test.com', role: 'user' })
    await ageLastActivity('dormant-student', 25)
    await warnDaysAgo('dormant-student', 31)

    const result = await purgeInactiveAccounts()

    expect(result).toEqual({ warned: 0, purged: 1 })
    expect(await findUser('dormant-student')).toBeUndefined()
    expect(sendStudentAccountDeletedEmail).toHaveBeenCalledWith('dormant@test.com')
    expect(deleteBrevoContact).toHaveBeenCalledWith('dormant@test.com')
  })

  it('ne supprime jamais un compte qui n’a pas été prévenu, même très inactif', async () => {
    await createUser({ id: 'never-warned', role: 'user' })
    await ageLastActivity('never-warned', 30)

    const result = await purgeInactiveAccounts()

    expect(result).toEqual({ warned: 1, purged: 0 })
    expect(await findUser('never-warned')).toBeDefined()
  })

  it('attend les 30 jours de préavis avant de supprimer', async () => {
    await createUser({ id: 'recently-warned', role: 'user' })
    await ageLastActivity('recently-warned', 25)
    await warnDaysAgo('recently-warned', 29)

    expect(await purgeInactiveAccounts()).toEqual({ warned: 0, purged: 0 })
    expect(await findUser('recently-warned')).toBeDefined()
  })

  it('épargne les comptes gestionnaires et admins', async () => {
    await createUser({ id: 'dormant-owner', role: 'owner' })
    await createUser({ id: 'dormant-admin', role: 'admin' })
    for (const id of ['dormant-owner', 'dormant-admin']) {
      await ageLastActivity(id, 36)
      await warnDaysAgo(id, 60)
    }

    expect(await purgeInactiveAccounts()).toEqual({ warned: 0, purged: 0 })
    expect(await findUser('dormant-owner')).toBeDefined()
    expect(await findUser('dormant-admin')).toBeDefined()
  })

  it('compte sans rien envoyer ni supprimer en dry-run', async () => {
    await createUser({ id: 'to-warn', role: 'user' })
    await ageLastActivity('to-warn', 24)
    await createUser({ id: 'to-purge', role: 'user' })
    await ageLastActivity('to-purge', 25)
    await warnDaysAgo('to-purge', 40)

    expect(await purgeInactiveAccounts({ dryRun: true })).toEqual({ warned: 1, purged: 1 })
    expect(await findUser('to-purge')).toBeDefined()
    expect(sendStudentAccountDeletionWarningEmail).not.toHaveBeenCalled()
    expect(sendStudentAccountDeletedEmail).not.toHaveBeenCalled()
  })
})
