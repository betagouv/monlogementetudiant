import { closeDb } from '~/server/db'
import { backfillReminderEmailEvents } from '~/server/reminders/backfill-reminder-email-events'

interface BackfillReminderEventsOptions {
  from?: string
  to?: string
  dryRun?: boolean
  verbose?: boolean
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/

export async function backfillReminderEventsCommand(options: BackfillReminderEventsOptions): Promise<void> {
  for (const [name, value] of [
    ['--from', options.from],
    ['--to', options.to],
  ] as const) {
    if (value && !ISO_DAY.test(value)) throw new Error(`${name} attend une date AAAA-MM-JJ (reçu : ${value})`)
  }

  console.log('📬 Rattrapage des événements Brevo des relances (API limitée à 5 requêtes par minute : une requête toutes les 13 s)...')
  try {
    const result = await backfillReminderEmailEvents({
      from: options.from,
      to: options.to,
      dryRun: options.dryRun,
      onPage: options.verbose
        ? ({ templateId, start, end, offset, count }) =>
            console.log(`  template ${templateId} · ${start} → ${end} · offset ${offset} : ${count} événement(s)`)
        : undefined,
    })
    if (!result) {
      console.log('  Aucune relance enregistrée : rien à rattraper.')
      return
    }
    const prefix = options.dryRun ? '[dry-run] ' : '✅ '
    console.log(
      `\n  ${prefix}${result.from} → ${result.to} : ${result.fetched} événement(s) lus, ${result.matched} rattaché(s) à ${result.messages} relance(s)`,
    )
  } catch (error) {
    console.error(`\n❌ Rattrapage échoué : ${error instanceof Error ? error.message : String(error)}`)
    throw error
  } finally {
    await closeDb()
  }
}
