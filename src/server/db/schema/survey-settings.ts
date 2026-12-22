import { boolean, date, pgEnum, pgTable, text, timestamp } from 'drizzle-orm/pg-core'
import { user } from './auth'

export const SURVEY_KEYS = ['scholarship', 'placement', 'annual_update'] as const
export type TSurveyKey = (typeof SURVEY_KEYS)[number]

export const surveyKeyEnum = pgEnum('survey_key', SURVEY_KEYS)

export const surveySettings = pgTable('survey_setting', {
  survey: surveyKeyEnum().primaryKey(),
  enabled: boolean().notNull().default(false),
  endDate: date('end_date'),
  updatedByUserId: text('updated_by_user_id').references(() => user.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})
