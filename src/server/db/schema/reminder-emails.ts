import { bigint, index, pgTable, text, timestamp, unique, varchar } from 'drizzle-orm/pg-core'
import type { EReminderType } from '~/enums/reminder-email'
import type { InactivityReason } from '~/server/bailleur/inactivity-rules'
import type { TReminderEmailEvent } from '~/server/reminders/email-status'
import { accommodations } from './accommodations'
import { user } from './auth'
import { owners } from './owners'

export const reminderEmails = pgTable(
  'reminder_email',
  {
    id: bigint({ mode: 'number' }).primaryKey().generatedByDefaultAsIdentity(),
    messageId: varchar('message_id', { length: 255 }).notNull().unique(),
    type: varchar({ length: 50 }).$type<EReminderType>().notNull(),
    userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
    ownerId: bigint('owner_id', { mode: 'number' }).references(() => owners.id, { onDelete: 'set null' }),
    recipientEmail: varchar('recipient_email', { length: 255 }).notNull(),
    sentAt: timestamp('sent_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('reminder_email_sent_at_idx').on(table.sentAt)],
)

export const reminderEmailItems = pgTable(
  'reminder_email_item',
  {
    id: bigint({ mode: 'number' }).primaryKey().generatedByDefaultAsIdentity(),
    reminderEmailId: bigint('reminder_email_id', { mode: 'number' })
      .notNull()
      .references(() => reminderEmails.id, { onDelete: 'cascade' }),
    accommodationId: bigint('accommodation_id', { mode: 'number' })
      .notNull()
      .references(() => accommodations.id, { onDelete: 'cascade' }),
    reason: varchar({ length: 50 }).$type<InactivityReason>().notNull(),
  },
  (table) => [index('reminder_email_item_reminder_email_id_idx').on(table.reminderEmailId)],
)

/**
 * Événements Brevo (webhook transactionnel) des relances. Rattachés par `message_id` et non par clé
 * étrangère : le webhook « request » peut arriver avant que la relance soit enregistrée en base.
 * Un seul enregistrement par couple (message, événement), daté de sa première occurrence : rejouer
 * un webhook ne change rien.
 */
export const reminderEmailEvents = pgTable(
  'reminder_email_event',
  {
    id: bigint({ mode: 'number' }).primaryKey().generatedByDefaultAsIdentity(),
    messageId: varchar('message_id', { length: 255 }).notNull(),
    event: varchar({ length: 30 }).$type<TReminderEmailEvent>().notNull(),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull(),
    receivedAt: timestamp('received_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [unique('reminder_email_event_message_event_unique').on(table.messageId, table.event)],
)
