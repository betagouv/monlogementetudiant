import { bigint, index, pgTable, text, timestamp, unique, varchar } from 'drizzle-orm/pg-core'
import type { EContactDeactivationReason } from '~/enums/contact-deactivation-reason'
import { user } from './auth'
import { owners } from './owners'

export const ownerContactDeactivationReasons = pgTable(
  'owner_contact_deactivation_reason',
  {
    id: bigint({ mode: 'number' }).primaryKey().generatedByDefaultAsIdentity(),
    ownerId: bigint('owner_id', { mode: 'number' })
      .notNull()
      .references(() => owners.id, { onDelete: 'cascade' }),
    userId: text('user_id').references(() => user.id, { onDelete: 'set null' }),
    reason: varchar({ length: 30 }).$type<EContactDeactivationReason>().notNull(),
    deactivatedAt: timestamp('deactivated_at', { withTimezone: true }).notNull(),
    answeredAt: timestamp('answered_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('owner_contact_deactivation_reason_respondent_unique').on(t.ownerId, t.userId, t.deactivatedAt),
    index('owner_contact_deactivation_reason_answered_at_idx').on(t.answeredAt),
  ],
)
