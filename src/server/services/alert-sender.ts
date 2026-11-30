import { and, eq, inArray, isNull, type SQL, sql } from 'drizzle-orm'
import { EXPANDED_SEARCH_PAGE_SIZE } from '~/lib/accommodations-expanded-search'
import { db } from '~/server/db'
import { accommodationAddresses, accommodations, alertJobs, cities, studentAlerts, user } from '~/server/db/schema'
import { env } from '~/server/env'
import { enqueueJob } from '~/server/jobs/enqueue'
import { getAccommodationPath } from '~/utils/get-accommodation-url'
import { maskEmail } from '~/utils/mask-email'
import { BrevoRejectedError, sendStudentAlertEmail } from './brevo'

export const MAX_ATTEMPTS = 3

const BREVO_DELAY_MS = 100
const ALERT_BATCH_DELAY_MS = 60_000
const ALERT_RETRY_DELAY_MS = 30 * 60_000
export const ALERT_SEND_QUEUE = 'alert-send'

// Un lot = un e-mail : une alerte (alert + similar), ou tous les favoris d'un étudiant.
export type TAlertBatchKey = { kind: 'alert'; studentAlertId: number } | { kind: 'favorite'; userId: string }

export function alertBatchJobKey(key: TAlertBatchKey): string {
  return key.kind === 'alert' ? `alert:${key.studentAlertId}` : `favorite:${key.userId}`
}

export function alertBatchKeyOf(row: {
  source: 'alert' | 'favorite' | 'similar'
  userId: string
  studentAlertId: number | null
}): TAlertBatchKey | null {
  if (row.source === 'favorite') return { kind: 'favorite', userId: row.userId }
  if (row.studentAlertId == null) return null
  return { kind: 'alert', studentAlertId: row.studentAlertId }
}

export async function enqueueAlertBatch(
  conn: Pick<typeof db, 'execute'>,
  key: TAlertBatchKey,
  options: { runAt?: Date } = {},
): Promise<void> {
  await enqueueJob(conn, 'send-alert-batch', key, {
    jobKey: alertBatchJobKey(key),
    jobKeyMode: 'preserve_run_at',
    runAt: options.runAt ?? new Date(Date.now() + ALERT_BATCH_DELAY_MS),
    maxAttempts: MAX_ATTEMPTS,
    queueName: ALERT_SEND_QUEUE,
  })
}

function batchCondition(key: TAlertBatchKey): SQL | undefined {
  return key.kind === 'alert'
    ? and(eq(alertJobs.studentAlertId, key.studentAlertId), inArray(alertJobs.source, ['alert', 'similar']))
    : and(eq(alertJobs.userId, key.userId), eq(alertJobs.source, 'favorite'))
}

function loadClaimedRows(ids: number[]) {
  return db
    .select({
      jobId: alertJobs.id,
      source: alertJobs.source,
      alertName: studentAlerts.name,
      userEmail: user.email,
      userFirstname: user.firstname,
      accommodationName: accommodations.name,
      accommodationSlug: accommodations.slug,
      cityName: cities.name,
    })
    .from(alertJobs)
    .innerJoin(user, eq(alertJobs.userId, user.id))
    .leftJoin(studentAlerts, eq(alertJobs.studentAlertId, studentAlerts.id))
    .innerJoin(accommodations, eq(alertJobs.accommodationId, accommodations.id))
    .leftJoin(
      accommodationAddresses,
      and(eq(accommodationAddresses.accommodationId, accommodations.id), eq(accommodationAddresses.isMain, true)),
    )
    .leftJoin(cities, eq(accommodationAddresses.cityId, cities.id))
    .where(inArray(alertJobs.id, ids))
    .orderBy(alertJobs.id)
}

export type TAlertBatchResult = { sent: boolean; housings: number; failed: boolean }

export async function sendAlertBatch(key: TAlertBatchKey, attempt: { number: number; max: number }): Promise<TAlertBatchResult> {
  if (env.NEXT_PUBLIC_APP_ENV !== 'production') {
    console.info(`[${env.NEXT_PUBLIC_APP_ENV}] lot ${alertBatchJobKey(key)} non envoyé hors production`)
    return { sent: false, housings: 0, failed: false }
  }

  // Réservation des lignes avant l'envoi : une relance (échec de la mise à jour finale, worker
  // redémarré) ne retrouve plus ces lignes et ne renvoie donc pas un e-mail peut-être déjà parti.
  // L'UPDATE est atomique ligne à ligne : deux envois concurrents ne réservent jamais la même.
  const sendId = crypto.randomUUID()
  const claimed = await db
    .update(alertJobs)
    .set({ claimedAt: new Date(), sendId })
    .where(and(eq(alertJobs.status, 'pending'), isNull(alertJobs.claimedAt), batchCondition(key)))
    .returning({ id: alertJobs.id })
  if (claimed.length === 0) return { sent: false, housings: 0, failed: false }
  const claimedIds = claimed.map((row) => row.id)

  // Tant que rien n'est parti, une erreur rend les lignes à la relance plutôt que de les laisser
  // réservées (elles finiraient soldées en échec sans qu'aucun e-mail ait été tenté).
  const releaseClaim = () => db.update(alertJobs).set({ claimedAt: null }).where(inArray(alertJobs.id, claimedIds))

  let rows: Awaited<ReturnType<typeof loadClaimedRows>>
  try {
    rows = await loadClaimedRows(claimedIds)
  } catch (error) {
    await releaseClaim()
    throw error
  }

  if (rows.length === 0) {
    await releaseClaim()
    return { sent: false, housings: 0, failed: false }
  }

  const [first] = rows
  const alertName = key.kind === 'favorite' ? 'Mes favoris' : (first.alertName ?? 'Mon alerte')
  const housings: { nom: string; url: string }[] = []
  // Les suggestions sont plafonnées ; les lignes excédentaires sont soldées avec le lot.
  const suggestions: { nom: string; url: string }[] = []
  for (const row of rows) {
    const path = row.cityName ? getAccommodationPath(row.cityName, row.accommodationSlug) : '/trouver-un-logement-etudiant'
    const line = { nom: row.accommodationName, url: `${env.BASE_URL}${path}` }
    if (row.source === 'similar') {
      if (suggestions.length < EXPANDED_SEARCH_PAGE_SIZE) suggestions.push(line)
    } else {
      housings.push(line)
    }
  }

  const jobIds = rows.map((row) => row.jobId)

  let sendFailed = false
  let sendError: unknown
  try {
    await sendStudentAlertEmail(first.userEmail, {
      firstName: first.userFirstname ?? '',
      alertName,
      accommodations: housings,
      suggestions,
    })
  } catch (error) {
    sendFailed = true
    sendError = error
  } finally {
    await new Promise((resolve) => setTimeout(resolve, BREVO_DELAY_MS))
  }

  if (sendFailed && !(sendError instanceof BrevoRejectedError)) {
    // Délai dépassé ou coupure réseau : Brevo a pu accepter l'e-mail sans que sa réponse nous
    // parvienne. La réservation est conservée pour ne pas le renvoyer ; passé une heure,
    // `settleStaleAlertClaims` solde ces lignes en échec et l'équipe en est avertie.
    const message = sendError instanceof Error ? sendError.message : 'Erreur inconnue'
    await db
      .update(alertJobs)
      .set({ error: `Issue de l'envoi inconnue : ${message}`, sendId })
      .where(inArray(alertJobs.id, jobIds))
    console.error(`  ? ${maskEmail(first.userEmail)} — issue inconnue, non relancé — ${message}`)
    return { sent: false, housings: 0, failed: true }
  }

  if (sendFailed) {
    const message = sendError instanceof Error ? sendError.message : 'Erreur inconnue'
    // Une ligne ne passe en échec définitif qu'à sa propre dernière tentative ; les autres sont
    // relancées dans 30 min.
    await db.transaction(async (tx) => {
      const updated = await tx
        .update(alertJobs)
        .set({
          attempts: sql`${alertJobs.attempts} + 1`,
          error: message,
          sendId,
          // Brevo a refusé l'envoi : rien n'est parti, la ligne redevient disponible pour la relance.
          claimedAt: null,
          status: sql`case when ${alertJobs.attempts} + 1 >= ${MAX_ATTEMPTS} then 'failed' else 'pending' end::alert_job_status`,
        })
        .where(inArray(alertJobs.id, jobIds))
        .returning({ status: alertJobs.status })
      if (updated.some((row) => row.status === 'pending')) {
        await enqueueAlertBatch(tx, key, { runAt: new Date(Date.now() + ALERT_RETRY_DELAY_MS) })
      }
    })
    console.error(`  ✗ ${maskEmail(first.userEmail)} — tentative ${attempt.number}/${attempt.max} — ${message}`)
    return { sent: false, housings: 0, failed: true }
  }

  await db
    .update(alertJobs)
    .set({ status: 'sent', sentAt: new Date(), sendId, attempts: sql`${alertJobs.attempts} + 1` })
    .where(inArray(alertJobs.id, jobIds))

  return { sent: true, housings: housings.length + suggestions.length, failed: false }
}
