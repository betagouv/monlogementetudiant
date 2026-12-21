import { sql } from 'drizzle-orm'
import { bigint, boolean, check, integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core'
import { accommodations } from './accommodations'
import { user } from './auth'
import { owners } from './owners'

export const placementSurveyAnswers = pgTable(
  'placement_survey_answer',
  {
    id: bigint({ mode: 'number' }).primaryKey().generatedByDefaultAsIdentity(),
    accommodationId: bigint('accommodation_id', { mode: 'number' })
      .notNull()
      .unique('placement_survey_answer_accommodation_id_unique')
      .references(() => accommodations.id, { onDelete: 'cascade' }),
    allocatedCount: integer('allocated_count'),
    mleCount: integer('mle_count'),
    notTracked: boolean('not_tracked').notNull().default(false),
    updatedByUserId: text('updated_by_user_id').references(() => user.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('placement_survey_answer_allocated_check', sql`${t.allocatedCount} >= 0`),
    check('placement_survey_answer_mle_check', sql`${t.mleCount} >= 0`),
  ],
)

export const placementSurveyOwners = pgTable(
  'placement_survey_owner',
  {
    id: bigint({ mode: 'number' }).primaryKey().generatedByDefaultAsIdentity(),
    ownerId: bigint('owner_id', { mode: 'number' })
      .notNull()
      .unique('placement_survey_owner_owner_id_unique')
      .references(() => owners.id, { onDelete: 'cascade' }),
    globalAllocatedCount: integer('global_allocated_count'),
    globalMleCount: integer('global_mle_count'),
    globalMleRate: integer('global_mle_rate'),
    sourceUnknown: boolean('source_unknown').notNull().default(false),
    comment: text(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    completedByUserId: text('completed_by_user_id').references(() => user.id, { onDelete: 'set null' }),
    updatedByUserId: text('updated_by_user_id').references(() => user.id, { onDelete: 'set null' }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check('placement_survey_owner_allocated_check', sql`${t.globalAllocatedCount} >= 0`),
    check('placement_survey_owner_mle_check', sql`${t.globalMleCount} >= 0`),
    check('placement_survey_owner_rate_check', sql`${t.globalMleRate} BETWEEN 0 AND 100`),
  ],
)
