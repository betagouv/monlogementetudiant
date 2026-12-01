import { and, count, eq, gte, lt } from 'drizzle-orm'
import { db } from '~/server/db'
import { user } from '~/server/db/schema/auth'
import { sendStudentAccountDeletionWarningEmail } from '~/server/services/brevo'
import { deleteUserAccount } from '~/server/users/delete-account'
import { maskEmail } from '~/utils/mask-email'
import { DAY_MS } from '~/utils/time'

export const INACTIVE_ACCOUNT_RETENTION_MONTHS = 24
export const FINAL_WARNING_DAYS = 15

const monthsBefore = (date: Date, months: number): Date => {
  const result = new Date(date)
  result.setMonth(result.getMonth() - months)
  return result
}

const daysBefore = (date: Date, days: number): Date => new Date(date.getTime() - days * DAY_MS)

export const WARNING_STAGES = [
  { stage: 1, delay: '6 mois', threshold: (now: Date) => monthsBefore(now, INACTIVE_ACCOUNT_RETENTION_MONTHS - 6) },
  { stage: 2, delay: '3 mois', threshold: (now: Date) => monthsBefore(now, INACTIVE_ACCOUNT_RETENTION_MONTHS - 3) },
  {
    stage: 3,
    delay: `${FINAL_WARNING_DAYS} jours`,
    threshold: (now: Date) => daysBefore(monthsBefore(now, INACTIVE_ACCOUNT_RETENTION_MONTHS), -FINAL_WARNING_DAYS),
  },
] as const

const FINAL_STAGE = WARNING_STAGES[WARNING_STAGES.length - 1].stage

export interface PurgeInactiveAccountsResult {
  warned: number
  purged: number
}

const deletionCondition = (now: Date) =>
  and(
    eq(user.role, 'user'),
    gte(user.inactivityWarningStage, FINAL_STAGE),
    lt(user.inactivityWarningSentAt, daysBefore(now, FINAL_WARNING_DAYS)),
    lt(user.lastActiveAt, monthsBefore(now, INACTIVE_ACCOUNT_RETENTION_MONTHS)),
  )

const findDueWarnings = async (now: Date) => {
  const candidates = await db
    .select({
      id: user.id,
      email: user.email,
      lastActiveAt: user.lastActiveAt,
      stage: user.inactivityWarningStage,
    })
    .from(user)
    .where(
      and(eq(user.role, 'user'), lt(user.inactivityWarningStage, FINAL_STAGE), lt(user.lastActiveAt, WARNING_STAGES[0].threshold(now))),
    )

  return candidates.flatMap((account) => {
    const due = [...WARNING_STAGES].reverse().find(({ threshold }) => account.lastActiveAt < threshold(now))
    return due && due.stage > account.stage ? [{ account, due }] : []
  })
}

const deletionDateFor = (lastActiveAt: Date, now: Date): Date => {
  const scheduled = new Date(lastActiveAt)
  scheduled.setMonth(scheduled.getMonth() + INACTIVE_ACCOUNT_RETENTION_MONTHS)
  const earliest = new Date(now.getTime() + FINAL_WARNING_DAYS * DAY_MS)
  return scheduled > earliest ? scheduled : earliest
}

export const purgeInactiveAccounts = async ({ dryRun = false } = {}): Promise<PurgeInactiveAccountsResult> => {
  const now = new Date()
  const dueWarnings = await findDueWarnings(now)

  if (dryRun) {
    const [toPurge] = await db.select({ n: count() }).from(user).where(deletionCondition(now))
    return { warned: dueWarnings.length, purged: toPurge?.n ?? 0 }
  }

  const toPurge = await db.select({ id: user.id }).from(user).where(deletionCondition(now))
  let purged = 0
  for (const account of toPurge) {
    if (await deleteUserAccount(account.id, { notify: true })) purged++
  }

  let warned = 0
  for (const { account, due } of dueWarnings) {
    try {
      await sendStudentAccountDeletionWarningEmail(account.email, {
        delay: due.delay,
        deletionDate: deletionDateFor(account.lastActiveAt, now),
      })
      await db.update(user).set({ inactivityWarningStage: due.stage, inactivityWarningSentAt: now }).where(eq(user.id, account.id))
      warned++
    } catch (error) {
      console.error(`Échec de l'envoi du rappel de suppression à ${maskEmail(account.email)}`, error)
    }
  }

  return { warned, purged }
}
