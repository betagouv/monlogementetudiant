import { and, count, eq, gte, lt } from 'drizzle-orm'
import { db } from '~/server/db'
import { loginCodeFailures } from '~/server/db/schema/login-code-failures'

/** Au-delà, la connexion par code est refusée pour cet e-mail jusqu'à la fin de la fenêtre. */
export const MAX_LOGIN_CODE_FAILURES = 10
export const LOGIN_CODE_FAILURE_WINDOW_MS = 60 * 60 * 1000

const normalizeEmail = (email: string) => email.trim().toLowerCase()

const windowStart = () => new Date(Date.now() - LOGIN_CODE_FAILURE_WINDOW_MS)

export async function isLoginCodeLocked(email: string): Promise<boolean> {
  const [row] = await db
    .select({ total: count() })
    .from(loginCodeFailures)
    .where(and(eq(loginCodeFailures.email, normalizeEmail(email)), gte(loginCodeFailures.createdAt, windowStart())))
  return (row?.total ?? 0) >= MAX_LOGIN_CODE_FAILURES
}

export async function recordLoginCodeFailure(email: string): Promise<void> {
  await db.insert(loginCodeFailures).values({ email: normalizeEmail(email) })
  // La table ne sert qu'à la fenêtre courante : on l'élague au fil de l'eau.
  await db.delete(loginCodeFailures).where(lt(loginCodeFailures.createdAt, windowStart()))
}

export async function clearLoginCodeFailures(email: string): Promise<void> {
  await db.delete(loginCodeFailures).where(eq(loginCodeFailures.email, normalizeEmail(email)))
}
