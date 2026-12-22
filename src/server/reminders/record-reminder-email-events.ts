import { sql } from 'drizzle-orm'
import { db } from '~/server/db'
import { reminderEmailEvents } from '~/server/db/schema/reminder-emails'
import type { TReminderEmailEvent } from './email-status'

export type TReminderEmailEventRecord = { messageId: string; event: TReminderEmailEvent; occurredAt: Date }

/**
 * Idempotent : un webhook rejoué ou un rattrapage relancé ne crée pas de doublon. Pour un même
 * couple (message, événement), on garde la première occurrence, quel que soit l'ordre de réception.
 */
export async function recordReminderEmailEvents(records: TReminderEmailEventRecord[]): Promise<void> {
  // Un même INSERT … ON CONFLICT ne peut pas toucher deux fois la même ligne : on dédoublonne avant.
  const earliest = new Map<string, TReminderEmailEventRecord>()
  for (const record of records) {
    const key = `${record.messageId}\u0000${record.event}`
    const known = earliest.get(key)
    if (!known || record.occurredAt.getTime() < known.occurredAt.getTime()) earliest.set(key, record)
  }
  if (earliest.size === 0) return
  await db
    .insert(reminderEmailEvents)
    .values([...earliest.values()])
    .onConflictDoUpdate({
      target: [reminderEmailEvents.messageId, reminderEmailEvents.event],
      set: { occurredAt: sql`least(${reminderEmailEvents.occurredAt}, excluded.occurred_at)` },
    })
}
