import { hashPassword } from 'better-auth/crypto'
import { eq } from 'drizzle-orm'
import { describe, expect, it, vi } from 'vitest'
import { account, session } from '~/server/db/schema/auth'
import { createUser } from './fixtures/factories'
import { createAdminSessionCookie, SESSION_COOKIE_NAME } from './helpers/admin-session'
import './helpers/setup-integration'
import { getTestDb } from './helpers/test-db'

vi.mock('next/headers', async () => {
  const { testCookies } = await import('./helpers/test-cookies')
  return { headers: () => new Headers(), cookies: async () => testCookies }
})

import { auth, isProConnectCallback } from '~/services/better-auth'

const PASSWORD = 'motDePasseHerite123!'

const createAccountWithPassword = async (id: string, role: 'admin' | 'owner' | 'user') => {
  const email = `${id}@test.com`
  await createUser({ id, name: 'Compte', email, emailVerified: true, role })
  await getTestDb()
    .insert(account)
    .values({ id: `account-${id}`, userId: id, accountId: id, providerId: 'credential', password: await hashPassword(PASSWORD) })
  return email
}

const sessionsOf = (userId: string) => getTestDb().select().from(session).where(eq(session.userId, userId))

describe('connexion des administrateurs', () => {
  it("refuse d'ouvrir une session à un administrateur hors ProConnect", async () => {
    const email = await createAccountWithPassword('admin-mdp', 'admin')

    await expect(auth.api.signInEmail({ body: { email, password: PASSWORD }, headers: new Headers() })).rejects.toMatchObject({
      status: 'UNAUTHORIZED',
    })
    expect(await sessionsOf('admin-mdp')).toHaveLength(0)
  })

  it('laisse les autres rôles se connecter par leur parcours habituel', async () => {
    const email = await createAccountWithPassword('etudiant-mdp', 'user')

    await auth.api.signInEmail({ body: { email, password: PASSWORD }, headers: new Headers() })

    expect(await sessionsOf('etudiant-mdp')).toHaveLength(1)
  })

  it('ne reconnaît que le retour du fournisseur ProConnect', () => {
    expect(isProConnectCallback({ path: '/callback/:id', params: { id: 'proconnect' } })).toBe(true)
    expect(isProConnectCallback({ path: '/callback/:id', params: { id: 'autre' } })).toBe(false)
    expect(isProConnectCallback({ path: '/sign-in/email', params: { id: 'proconnect' } })).toBe(false)
    expect(isProConnectCallback(null)).toBe(false)
  })

  it('reconnaît la session posée en base par les tests', async () => {
    await createUser({ id: 'admin-session', name: 'Admin', email: 'admin-session@test.com', role: 'admin' })
    const cookie = await createAdminSessionCookie('admin-session')

    const result = await auth.api.getSession({ headers: new Headers({ cookie: `${SESSION_COOKIE_NAME}=${cookie}` }) })

    expect(result?.user.id).toBe('admin-session')
  })
})
