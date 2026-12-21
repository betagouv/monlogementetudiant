import { inArray, min } from 'drizzle-orm'
import { db } from '~/server/db'
import { reminderEmails } from '~/server/db/schema/reminder-emails'
import { fetchReminderEventsFromApi } from '~/server/services/brevo-reminders'
import { recordReminderEmailEvents } from './record-reminder-email-events'
import { REMINDER_TEMPLATE_IDS } from './reminder-templates'

const BATCH = 1000

const today = () => new Date().toISOString().slice(0, 10)

type TBackfillOptions = {
  from?: string
  to?: string
  dryRun?: boolean
  onPage?: Parameters<typeof fetchReminderEventsFromApi>[0]['onPage']
  wait?: (ms: number) => Promise<unknown>
}

export type TBackfillResult = { from: string; to: string; fetched: number; matched: number; messages: number }

/**
 * Rattrape, depuis l'API d'événements Brevo, les événements des relances envoyées avant la mise en
 * place du webhook (ou pendant une panne de celui-ci). Ne garde que les messages présents dans
 * `reminder_email`. Relançable sans risque : l'enregistrement est idempotent.
 */
export async function backfillReminderEmailEvents(options: TBackfillOptions = {}): Promise<TBackfillResult | null> {
  let from = options.from
  if (!from) {
    const [{ firstSentAt }] = await db.select({ firstSentAt: min(reminderEmails.sentAt) }).from(reminderEmails)
    if (!firstSentAt) return null
    from = firstSentAt.toISOString().slice(0, 10)
  }
  const to = options.to ?? today()

  const events = await fetchReminderEventsFromApi({
    templateIds: REMINDER_TEMPLATE_IDS,
    from,
    to,
    onPage: options.onPage,
    wait: options.wait,
  })

  const messageIds = [...new Set(events.map((event) => event.messageId))]
  const known = new Set<string>()
  for (let i = 0; i < messageIds.length; i += BATCH) {
    const rows = await db
      .select({ messageId: reminderEmails.messageId })
      .from(reminderEmails)
      .where(inArray(reminderEmails.messageId, messageIds.slice(i, i + BATCH)))
    for (const row of rows) known.add(row.messageId)
  }

  const records = events.filter((event) => known.has(event.messageId))
  if (!options.dryRun) {
    for (let i = 0; i < records.length; i += BATCH) await recordReminderEmailEvents(records.slice(i, i + BATCH))
  }
  return { from, to, fetched: events.length, matched: records.length, messages: known.size }
}
