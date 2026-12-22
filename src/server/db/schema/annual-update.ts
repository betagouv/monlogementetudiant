import { bigint, integer, pgEnum, pgTable, text, timestamp, unique } from 'drizzle-orm/pg-core'
import { accommodations } from './accommodations'
import { user } from './auth'

export const annualRentConfirmations = pgTable(
  'annual_rent_confirmation',
  {
    id: bigint({ mode: 'number' }).primaryKey().generatedByDefaultAsIdentity(),
    accommodationId: bigint('accommodation_id', { mode: 'number' })
      .notNull()
      .references(() => accommodations.id, { onDelete: 'cascade' }),
    year: integer().notNull(),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }).notNull().defaultNow(),
    confirmedByUserId: text('confirmed_by_user_id').references(() => user.id, { onDelete: 'set null' }),
  },
  (t) => [unique('annual_rent_confirmation_accommodation_year_unique').on(t.accommodationId, t.year)],
)

export const keyInfoSnapshotTriggerEnum = pgEnum('key_info_snapshot_trigger', ['activation', 'manual'])

export const keyInfoSnapshots = pgTable('key_info_snapshot', {
  id: bigint({ mode: 'number' }).primaryKey().generatedByDefaultAsIdentity(),
  year: integer().notNull(),
  trigger: keyInfoSnapshotTriggerEnum().notNull(),
  residencesTotal: integer('residences_total').notNull(),
  residencesComplete: integer('residences_complete').notNull(),
  apartmentsTotal: integer('apartments_total').notNull(),
  apartmentsComplete: integer('apartments_complete').notNull(),
  rentsConfirmedResidences: integer('rents_confirmed_residences').notNull(),
  rentsConfirmedApartments: integer('rents_confirmed_apartments').notNull(),
  takenByUserId: text('taken_by_user_id').references(() => user.id, { onDelete: 'set null' }),
  takenAt: timestamp('taken_at', { withTimezone: true }).notNull().defaultNow(),
})
