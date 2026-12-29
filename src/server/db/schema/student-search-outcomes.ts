import { bigint, index, pgTable, text, timestamp, varchar } from 'drizzle-orm/pg-core'
import type { ESearchOutcomeAnswer, ESearchOutcomeSource } from '~/enums/search-outcome'
import { user } from './auth'

export const studentSearchOutcomes = pgTable(
  'student_search_outcome',
  {
    id: bigint({ mode: 'number' }).primaryKey().generatedByDefaultAsIdentity(),
    userId: text('user_id')
      .unique()
      .references(() => user.id, { onDelete: 'set null' }),
    answer: varchar({ length: 30 }).$type<ESearchOutcomeAnswer>().notNull(),
    source: varchar({ length: 30 }).$type<ESearchOutcomeSource>().notNull(),
    answeredAt: timestamp('answered_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('student_search_outcome_answered_at_idx').on(t.answeredAt)],
)
