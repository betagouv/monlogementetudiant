import { integer, pgTable, text, timestamp } from 'drizzle-orm/pg-core'

/**
 * Compteur d'événements de suivi par empreinte d'IP et par heure. Les mutations `tracking.*` sont
 * publiques et dédupliquées sur un cookie que le client contrôle : sans plafond, un script pouvait
 * gonfler à volonté les statistiques des bailleurs et la plus grosse table de la base.
 */
export const trackingRateLimits = pgTable('tracking_rate_limit', {
  ipHash: text('ip_hash').primaryKey(),
  windowStart: timestamp('window_start', { withTimezone: true }).notNull(),
  count: integer().notNull(),
})
