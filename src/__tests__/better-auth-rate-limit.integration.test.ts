import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { describe, expect, it, vi } from 'vitest'
import * as schema from '~/server/db/schema'
import { rateLimit } from '~/server/db/schema/auth'
import './helpers/setup-integration'
import { getTestDb } from './helpers/test-db'

vi.mock('next/headers', () => ({ headers: () => new Headers(), cookies: async () => ({ get: () => undefined }) }))

const { AUTH_RATE_LIMIT } = await import('~/services/better-auth')

// Better Auth n'active son limiteur qu'en production : on le force ici, avec la configuration réelle,
// pour vérifier que la table `rate_limit` convient à son stockage en base.
const buildAuth = (trustedProxies?: string[]) =>
  betterAuth({
    secret: 'test-secret-test-secret-test-secret',
    baseURL: 'http://localhost:3000',
    database: drizzleAdapter(getTestDb(), { provider: 'pg', schema }),
    emailAndPassword: { enabled: true },
    rateLimit: { ...AUTH_RATE_LIMIT, enabled: true },
    ...(trustedProxies ? { advanced: { ipAddress: { trustedProxies } } } : {}),
  })

const signIn = (auth: ReturnType<typeof buildAuth>, forwardedFor: string) =>
  auth.handler(
    new Request('http://localhost:3000/api/auth/sign-in/email', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': forwardedFor },
      body: JSON.stringify({ email: 'inconnu@example.fr', password: 'mauvais-mot-de-passe' }),
    }),
  )

describe('limiteur de Better Auth stocké en base', () => {
  it('refuse la 4e tentative de connexion d’une même IP dans la fenêtre et partage le compteur en base', async () => {
    const auth = buildAuth()
    const statuses: number[] = []
    for (let i = 0; i < 4; i++) statuses.push((await signIn(auth, '203.0.113.9')).status)

    expect(statuses.slice(0, 3)).not.toContain(429)
    expect(statuses[3]).toBe(429)

    // Une seconde instance (un autre container) lit le même compteur.
    expect((await signIn(buildAuth(), '203.0.113.9')).status).toBe(429)
    // Une autre IP n'est pas concernée.
    expect((await signIn(auth, '203.0.113.10')).status).not.toBe(429)

    const rows = await getTestDb().select().from(rateLimit)
    expect(rows.map((row) => row.key)).toContain('203.0.113.9|/sign-in/email')
  })

  it('ne limite jamais get-session et n’écrit aucun compteur pour elle', async () => {
    const auth = buildAuth()
    for (let i = 0; i < 120; i++) {
      const response = await auth.handler(
        new Request('http://localhost:3000/api/auth/get-session', { headers: { 'x-forwarded-for': '203.0.113.20' } }),
      )
      expect(response.status).not.toBe(429)
    }
    const rows = await getTestDb().select().from(rateLimit)
    expect(rows.some((row) => row.key.includes('/get-session'))).toBe(false)
  })

  it('avec les proxys de confiance, compte l’IP ajoutée par le routeur et non celle fournie par le client', async () => {
    const auth = buildAuth(['10.0.0.0/8'])
    await signIn(auth, '198.51.100.1, 203.0.113.30')
    await signIn(auth, '198.51.100.2, 203.0.113.30')

    const rows = await getTestDb().select().from(rateLimit)
    const keys = rows.map((row) => row.key)
    expect(keys).toContain('203.0.113.30|/sign-in/email')
    expect(keys.some((key) => key.startsWith('198.51.100.'))).toBe(false)
  })
})
