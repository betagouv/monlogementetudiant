import { eq } from 'drizzle-orm'
import { runOutcomeSurveys } from '~/server/contacts/outcome-survey'
import { closeDb, db } from '~/server/db'
import { importJobs } from '~/server/db/schema'
import { env } from '~/server/env'
import { CronPartialFailure } from '~/server/jobs/cron-failure'

interface SendOutcomeSurveysOptions {
  dryRun?: boolean
  verbose?: boolean
  force?: boolean
}

export async function sendOutcomeSurveysCommand(options: SendOutcomeSurveysOptions): Promise<void> {
  if (env.NEXT_PUBLIC_APP_ENV !== 'production' && !options.dryRun && !options.force) {
    console.info(
      `[${env.NEXT_PUBLIC_APP_ENV}] send-outcome-surveys ignoré hors production (utilisez --dry-run pour simuler ou --force pour envoyer)`,
    )
    return
  }

  console.log('⏳ Enquête d’attribution auprès des étudiants contactés...')

  let jobId: number | null = null
  if (!options.dryRun) {
    const [job] = await db
      .insert(importJobs)
      .values({
        type: 'outcome-surveys',
        status: 'running',
        source: 'outcome-surveys',
        createdBy: 'cron',
        startedAt: new Date(),
      })
      .returning({ id: importJobs.id })
    jobId = job.id
  }

  try {
    const { sent, failures } = await runOutcomeSurveys({
      dryRun: options.dryRun,
      verbose: options.verbose,
      sendOutsideProduction: options.force,
    })
    const prefix = options.dryRun ? '[dry-run] ' : ''

    console.log(`\n  ${prefix}Enquêtes envoyées : ${sent}`)
    if (options.dryRun) return

    if (jobId !== null) {
      await db
        .update(importJobs)
        .set({
          status: 'done',
          endedAt: new Date(),
          updatedAt: new Date(),
          summary: { errors: failures, context: { sent } },
        })
        .where(eq(importJobs.id, jobId))
    }

    if (failures.length > 0) {
      throw new CronPartialFailure(`${failures.length} envoi(s) en échec pendant l'enquête d'attribution`, failures)
    }
  } catch (error) {
    if (error instanceof CronPartialFailure) throw error
    const msg = error instanceof Error ? error.message : String(error)
    console.error(`\n❌ Enquête d'attribution échouée : ${msg}`)
    if (jobId !== null) {
      await db
        .update(importJobs)
        .set({ status: 'error', endedAt: new Date(), updatedAt: new Date(), summary: { errors: [msg] } })
        .where(eq(importJobs.id, jobId))
    }
    throw error
  } finally {
    await closeDb()
  }
}
