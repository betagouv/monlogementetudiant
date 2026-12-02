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

const setInactivity = (id: string, interval: string) =>
  getTestDb()
    .update(user)
    .set({ lastActiveAt: sql`now() - ${interval}::interval` })
    .where(eq(user.id, id))

const setWarning = (id: string, stage: number, daysAgo: number) =>
  getTestDb()
    .update(user)
    .set({ inactivityWarningStage: stage, inactivityWarningSentAt: sql`now() - ${`${daysAgo} days`}::interval` })
    .where(eq(user.id, id))

const findUser = (id: string) => getTestDb().query.user.findFirst({ where: eq(user.id, id) })

const sentDelays = () => sendStudentAccountDeletionWarningEmail.mock.calls.map(([, params]) => (params as { delay: string }).delay)

beforeEach(() => {
  for (const mock of [deleteBrevoContact, sendStudentAccountDeletedEmail, sendStudentAccountDeletionWarningEmail]) {
    mock.mockReset()
    mock.mockResolvedValue(undefined)
  }
  mockedEnv.NEXT_PUBLIC_APP_ENV = 'production'
})

describe('purgeInactiveAccounts — rappels', () => {
  it('ne prévient pas un compte inactif depuis moins de 18 mois', async () => {
    await createUser({ id: 'active', role: 'user' })
    await setInactivity('active', '17 months')

    expect(await purgeInactiveAccounts()).toEqual({ warned: 0, purged: 0 })
  })

  it('envoie le rappel « 6 mois » à 18 mois d’inactivité', async () => {
    await createUser({ id: 'stage-1', email: 'stage1@test.com', role: 'user' })
    await setInactivity('stage-1', '18 months 2 days')

    expect(await purgeInactiveAccounts()).toEqual({ warned: 1, purged: 0 })
    expect(sendStudentAccountDeletionWarningEmail).toHaveBeenCalledWith('stage1@test.com', {
      delay: '6 mois',
      deletionDate: expect.any(Date),
    })
    expect((await findUser('stage-1'))?.inactivityWarningStage).toBe(1)
  })

  it('envoie le rappel « 3 mois » à 21 mois, après le premier', async () => {
    await createUser({ id: 'stage-2', role: 'user' })
    await setInactivity('stage-2', '21 months 2 days')
    await setWarning('stage-2', 1, 90)

    await purgeInactiveAccounts()

    expect(sentDelays()).toEqual(['3 mois'])
    expect((await findUser('stage-2'))?.inactivityWarningStage).toBe(2)
  })

  it('envoie le rappel « 15 jours » à 15 jours de la suppression', async () => {
    await createUser({ id: 'stage-3', role: 'user' })
    await setInactivity('stage-3', '23 months 20 days')
    await setWarning('stage-3', 2, 80)

    await purgeInactiveAccounts()

    expect(sentDelays()).toEqual(['15 jours'])
    expect((await findUser('stage-3'))?.inactivityWarningStage).toBe(3)
  })

  it('n’envoie que le rappel le plus avancé quand plusieurs sont dus, et jamais deux fois', async () => {
    await createUser({ id: 'late', role: 'user' })
    await setInactivity('late', '22 months')

    await purgeInactiveAccounts()
    await purgeInactiveAccounts()

    expect(sentDelays()).toEqual(['3 mois'])
  })

  it('réessaie le lendemain si l’envoi échoue', async () => {
    await createUser({ id: 'send-fails', role: 'user' })
    await setInactivity('send-fails', '18 months 2 days')
    sendStudentAccountDeletionWarningEmail.mockRejectedValueOnce(new Error('Brevo indisponible'))

    expect(await purgeInactiveAccounts()).toEqual({ warned: 0, purged: 0 })
    expect((await findUser('send-fails'))?.inactivityWarningStage).toBe(0)
  })
})

describe('purgeInactiveAccounts — suppression', () => {
  it('supprime à 24 mois un compte qui a reçu le dernier rappel il y a 15 jours, et le lui confirme', async () => {
    await createUser({ id: 'dormant', email: 'dormant@test.com', firstname: 'Camille', lastname: 'Durand', role: 'user' })
    await setInactivity('dormant', '24 months 1 day')
    await setWarning('dormant', 3, 16)

    expect(await purgeInactiveAccounts()).toEqual({ warned: 0, purged: 1 })
    expect(await findUser('dormant')).toBeUndefined()
    expect(sendStudentAccountDeletedEmail).toHaveBeenCalledWith('dormant@test.com', { fullName: 'Camille Durand' })
    expect(deleteBrevoContact).toHaveBeenCalledWith('dormant@test.com')
  })

  it('ne supprime jamais sans le dernier rappel, même au-delà de 24 mois', async () => {
    await createUser({ id: 'no-final-warning', role: 'user' })
    await setInactivity('no-final-warning', '30 months')
    await setWarning('no-final-warning', 2, 100)

    await purgeInactiveAccounts()

    expect(await findUser('no-final-warning')).toBeDefined()
    expect(sentDelays()).toEqual(['15 jours'])
  })

  it('attend 15 jours après le dernier rappel', async () => {
    await createUser({ id: 'just-warned', role: 'user' })
    await setInactivity('just-warned', '24 months 1 day')
    await setWarning('just-warned', 3, 10)

    expect(await purgeInactiveAccounts()).toEqual({ warned: 0, purged: 0 })
    expect(await findUser('just-warned')).toBeDefined()
  })

  it('épargne les comptes gestionnaires et admins', async () => {
    await createUser({ id: 'dormant-owner', role: 'owner' })
    await createUser({ id: 'dormant-admin', role: 'admin' })
    for (const id of ['dormant-owner', 'dormant-admin']) {
      await setInactivity(id, '36 months')
      await setWarning(id, 3, 60)
    }

    expect(await purgeInactiveAccounts()).toEqual({ warned: 0, purged: 0 })
    expect(await findUser('dormant-owner')).toBeDefined()
    expect(await findUser('dormant-admin')).toBeDefined()
  })

  it('compte sans rien envoyer ni supprimer en dry-run', async () => {
    await createUser({ id: 'to-warn', role: 'user' })
    await setInactivity('to-warn', '19 months')
    await createUser({ id: 'to-purge', role: 'user' })
    await setInactivity('to-purge', '25 months')
    await setWarning('to-purge', 3, 20)

    expect(await purgeInactiveAccounts({ dryRun: true })).toEqual({ warned: 1, purged: 1 })
    expect(await findUser('to-purge')).toBeDefined()
    expect(sendStudentAccountDeletionWarningEmail).not.toHaveBeenCalled()
    expect(sendStudentAccountDeletedEmail).not.toHaveBeenCalled()
  })
})
