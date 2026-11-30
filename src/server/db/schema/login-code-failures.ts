import { bigint, index, pgTable, timestamp, varchar } from 'drizzle-orm/pg-core'

/**
 * Échecs de saisie du code de connexion, par e-mail. Le compteur de Better Auth (`allowedAttempts`)
 * repart à zéro à chaque nouveau code : celui-ci survit à la réémission et borne la force brute.
 */
export const loginCodeFailures = pgTable(
  'login_code_failure',
  {
    id: bigint({ mode: 'number' }).primaryKey().generatedByDefaultAsIdentity(),
    email: varchar({ length: 255 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('login_code_failure_email_created_at_idx').on(table.email, table.createdAt),
    index('login_code_failure_created_at_idx').on(table.createdAt),
  ],
)
