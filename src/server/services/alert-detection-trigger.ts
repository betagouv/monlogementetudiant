import * as Sentry from '@sentry/nextjs'
import { db } from '~/server/db'
import { enqueueJob } from '~/server/jobs/enqueue'

// best effort
export async function triggerAlertDetection(accommodationIds: number[]): Promise<void> {
  if (accommodationIds.length === 0) return
  try {
    // File dédiée : les détections passent une à une. Elles se sérialisent de toute façon sur un
    // verrou en base, mais chaque détection en attente immobiliserait une connexion du worker.
    await enqueueJob(db, 'detect-alerts', { accommodationIds }, { maxAttempts: 3, queueName: 'detect-alerts' })
  } catch (error) {
    console.error('[alert-detection] échec de la mise en file de la détection:', error)
    Sentry.captureException(error)
  }
}
