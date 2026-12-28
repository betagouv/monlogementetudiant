import { createHmac, randomBytes, randomUUID } from 'node:crypto'
import { session } from '../../server/db/schema/auth'
import { getTestDb } from './test-db'

export const SESSION_COOKIE_NAME = 'monlogementetudiant.session_token'

/**
 * Session d'administrateur posée directement en base : hors ProConnect, Better Auth refuse d'en
 * ouvrir une. Renvoie la valeur signée du cookie de session.
 */
export async function createAdminSessionCookie(userId: string, secret = process.env.AUTH_SECRET as string) {
  const token = randomBytes(24).toString('base64url')
  await getTestDb()
    .insert(session)
    .values({ id: randomUUID(), userId, token, expiresAt: new Date(Date.now() + 60 * 60 * 1000) })
  const signature = createHmac('sha256', secret).update(token).digest('base64')
  return encodeURIComponent(`${token}.${signature}`)
}
