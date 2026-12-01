import { bigint, index, pgTable, timestamp, varchar } from 'drizzle-orm/pg-core'

/**
 * Envois d'e-mails déclenchés par un visiteur non authentifié (renvoi du lien d'activation…), pour
 * les plafonner par adresse et par IP. Sans plafond, n'importe qui pouvait bombarder une adresse et
 * épuiser le quota Brevo, partagé par les liens de connexion des gestionnaires.
 */
export const emailSendEvents = pgTable(
  'email_send_event',
  {
    id: bigint({ mode: 'number' }).primaryKey().generatedByDefaultAsIdentity(),
    kind: varchar({ length: 50 }).notNull(),
    email: varchar({ length: 255 }).notNull(),
    ipHash: varchar('ip_hash', { length: 64 }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('email_send_event_kind_email_created_at_idx').on(table.kind, table.email, table.createdAt),
    index('email_send_event_kind_ip_created_at_idx').on(table.kind, table.ipHash, table.createdAt),
    index('email_send_event_created_at_idx').on(table.createdAt),
  ],
)
