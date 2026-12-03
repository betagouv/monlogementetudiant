import { and, count, eq, gte, isNull, lt } from 'drizzle-orm'
import { db } from '~/server/db'
import { loginCodeFailures } from '~/server/db/schema/login-code-failures'

/** Au-delà, la connexion par code est refusée pour ce couple e-mail / IP jusqu'à la fin de la fenêtre. */
export const MAX_LOGIN_CODE_FAILURES = 10
export const LOGIN_CODE_FAILURE_WINDOW_MS = 60 * 60 * 1000

const normalizeEmail = (email: string) => email.trim().toLowerCase()

const windowStart = () => new Date(Date.now() - LOGIN_CODE_FAILURE_WINDOW_MS)

const sameSource = (email: string, ipHash: string | null) =>
  and(eq(loginCodeFailures.email, normalizeEmail(email)), ipHash ? eq(loginCodeFailures.ipHash, ipHash) : isNull(loginCodeFailures.ipHash))

export async function isLoginCodeLocked(email: string, ipHash: string | null): Promise<boolean> {
  const [row] = await db
    .select({ total: count() })
    .from(loginCodeFailures)
    .where(and(sameSource(email, ipHash), gte(loginCodeFailures.createdAt, windowStart())))
  return (row?.total ?? 0) >= MAX_LOGIN_CODE_FAILURES
}

export async function recordLoginCodeFailure(email: string, ipHash: string | null): Promise<void> {
  await db.insert(loginCodeFailures).values({ email: normalizeEmail(email), ipHash })
  // La table ne sert qu'à la fenêtre courante : on l'élague au fil de l'eau.
  await db.delete(loginCodeFailures).where(lt(loginCodeFailures.createdAt, windowStart()))
}

export async function clearLoginCodeFailures(email: string): Promise<void> {
  await db.delete(loginCodeFailures).where(eq(loginCodeFailures.email, normalizeEmail(email)))
}
