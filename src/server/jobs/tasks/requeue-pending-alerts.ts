import { and, eq, isNotNull, isNull, lt, sql } from 'drizzle-orm'
import type { Task } from 'graphile-worker'
import { db } from '~/server/db'
import { alertJobs } from '~/server/db/schema'
import { env } from '~/server/env'
import { recordJobMetrics, withJobRun } from '~/server/jobs/job-run'
import { alertBatchJobKey, alertBatchKeyOf, enqueueAlertBatch, MAX_ATTEMPTS, type TAlertBatchKey } from '~/server/services/alert-sender'

/**
 * Une réservation n'est jamais libérée d'office : l'envoi a pu partir avant l'interruption, et la
 * relancer renverrait l'e-mail. Passé ce délai, la ligne est soldée en échec définitif, ce qui la
 * fait remonter à l'équipe via `report-alert-failures` plutôt que de la renvoyer à l'aveugle.
 */
export async function settleStaleAlertClaims(): Promise<number> {
  const settled = await db
    .update(alertJobs)
    .set({
      status: 'failed',
      attempts: MAX_ATTEMPTS,
      error: "Envoi interrompu après réservation : l'e-mail a pu partir, il n'est pas renvoyé automatiquement",
    })
    .where(and(eq(alertJobs.status, 'pending'), isNotNull(alertJobs.claimedAt), lt(alertJobs.claimedAt, sql`now() - interval '1 hour'`)))
    .returning({ id: alertJobs.id })
  return settled.length
}

export async function requeuePendingAlerts(): Promise<number> {
  if (env.NEXT_PUBLIC_APP_ENV !== 'production') return 0

  const rows = await db
    .selectDistinct({ source: alertJobs.source, userId: alertJobs.userId, studentAlertId: alertJobs.studentAlertId })
    .from(alertJobs)
    .where(and(eq(alertJobs.status, 'pending'), isNull(alertJobs.claimedAt), lt(alertJobs.createdAt, sql`now() - interval '10 minutes'`)))

  const batches = new Map<string, TAlertBatchKey>()
  for (const row of rows) {
    const key = alertBatchKeyOf(row)
    if (key) batches.set(alertBatchJobKey(key), key)
  }
  for (const key of batches.values()) await enqueueAlertBatch(db, key)
  return batches.size
}

export const requeuePendingAlertsTask: Task = async () => {
  await withJobRun('requeue-pending-alerts', 'scheduled', async () => {
    const settled = env.NEXT_PUBLIC_APP_ENV === 'production' ? await settleStaleAlertClaims() : 0
    const requeued = await requeuePendingAlerts()
    await recordJobMetrics({ requeued, settled })
  })
}
