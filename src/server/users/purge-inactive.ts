import { and, count, eq, isNotNull, isNull, lt } from 'drizzle-orm'
import { db } from '~/server/db'
import { user } from '~/server/db/schema/auth'
import { sendStudentAccountDeletionWarningEmail } from '~/server/services/brevo'
import { deleteUserAccount } from '~/server/users/delete-account'
import { maskEmail } from '~/utils/mask-email'
import { DAY_MS } from '~/utils/time'

export const INACTIVE_ACCOUNT_RETENTION_MONTHS = 24
export const INACTIVE_ACCOUNT_WARNING_DAYS = 30

export interface PurgeInactiveAccountsResult {
  warned: number
  purged: number
}

const monthsAgo = (months: number): Date => {
  const date = new Date()
  date.setMonth(date.getMonth() - months)
  return date
}

const warningCondition = () =>
  and(
    eq(user.role, 'user'),
    isNull(user.inactivityWarningSentAt),
    lt(user.lastActiveAt, new Date(monthsAgo(INACTIVE_ACCOUNT_RETENTION_MONTHS).getTime() + INACTIVE_ACCOUNT_WARNING_DAYS * DAY_MS)),
  )

const deletionCondition = () =>
  and(
    eq(user.role, 'user'),
    isNotNull(user.inactivityWarningSentAt),
    lt(user.inactivityWarningSentAt, new Date(Date.now() - INACTIVE_ACCOUNT_WARNING_DAYS * DAY_MS)),
    lt(user.lastActiveAt, monthsAgo(INACTIVE_ACCOUNT_RETENTION_MONTHS)),
  )

export const purgeInactiveAccounts = async ({ dryRun = false } = {}): Promise<PurgeInactiveAccountsResult> => {
  if (dryRun) {
    const [[toWarn], [toPurge]] = await Promise.all([
      db.select({ n: count() }).from(user).where(warningCondition()),
      db.select({ n: count() }).from(user).where(deletionCondition()),
    ])
    return { warned: toWarn?.n ?? 0, purged: toPurge?.n ?? 0 }
  }

  const toPurge = await db.select({ id: user.id }).from(user).where(deletionCondition())
  let purged = 0
  for (const account of toPurge) {
    if (await deleteUserAccount(account.id, { notify: true })) purged++
  }

  const toWarn = await db.select({ id: user.id, email: user.email }).from(user).where(warningCondition())
  const deletionDate = new Date(Date.now() + INACTIVE_ACCOUNT_WARNING_DAYS * DAY_MS)
  let warned = 0
  for (const account of toWarn) {
    try {
      await sendStudentAccountDeletionWarningEmail(account.email, deletionDate)
      await db.update(user).set({ inactivityWarningSentAt: new Date() }).where(eq(user.id, account.id))
      warned++
    } catch (error) {
      console.error(`Échec de l'envoi du préavis de suppression à ${maskEmail(account.email)}`, error)
    }
  }

  return { warned, purged }
}
