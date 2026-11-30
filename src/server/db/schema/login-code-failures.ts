import { bigint, index, pgTable, timestamp, varchar } from 'drizzle-orm/pg-core'

/**
 * Échecs de saisie du code de connexion, par e-mail et par empreinte d'IP. Le compteur de Better Auth
 * (`allowedAttempts`) repart à zéro à chaque nouveau code : celui-ci survit à la réémission et borne la
 * force brute. Compter par IP empêche un tiers de verrouiller la connexion d'un gestionnaire depuis
 * chez lui ; le volume global d'essais par e-mail reste borné par le plafond d'envois de codes.
 */
export const loginCodeFailures = pgTable(
  'login_code_failure',
  {
    id: bigint({ mode: 'number' }).primaryKey().generatedByDefaultAsIdentity(),
    email: varchar({ length: 255 }).notNull(),
    ipHash: varchar('ip_hash', { length: 64 }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('login_code_failure_email_ip_created_at_idx').on(table.email, table.ipHash, table.createdAt),
    index('login_code_failure_created_at_idx').on(table.createdAt),
  ],
)
