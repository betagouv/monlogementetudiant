import { sql } from 'drizzle-orm'
import { bigint, boolean, date, index, integer, pgEnum, pgTable, smallint, text, timestamp } from 'drizzle-orm/pg-core'

export const scholarshipStatusEnum = pgEnum('scholarship_status', ['yes', 'no', 'unknown'])
export const studyYearEnum = pgEnum('study_year', ['bac_1', 'bac_2', 'bac_3', 'bac_4', 'bac_5_plus'])
export const scholarshipTypeEnum = pgEnum('scholarship_type', [
  'crous_social',
  'crous_annual_specific',
  'french_government',
  'health_social_training',
  'other',
])
export const bailleurRoleEnum = pgEnum('bailleur_role', ['administrator', 'gestionnaire'])
export const bailleurPermissionEnum = pgEnum('bailleur_permission', ['manage_residences', 'manage_applications'])

export const user = pgTable(
  'user',
  {
    id: text().primaryKey(),
    email: text().notNull().unique(),
    emailVerified: boolean('email_verified').notNull().default(false),
    name: text().notNull(),
    image: text(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    lastActiveAt: timestamp('last_active_at', { withTimezone: true }).notNull().defaultNow(),
    inactivityWarningStage: smallint('inactivity_warning_stage').notNull().default(0),
    inactivityWarningSentAt: timestamp('inactivity_warning_sent_at', { withTimezone: true }),
    // Custom fields
    firstname: text().notNull().default(''),
    lastname: text().notNull().default(''),
    role: text().notNull().default('user'), // 'user' | 'owner' | 'admin'
    legacyUser: boolean('legacy_user').notNull().default(false),
    legacyId: integer('legacy_id'),
    ownerId: bigint('owner_id', { mode: 'number' }),
    bailleurRole: bailleurRoleEnum('bailleur_role'),
    bailleurPermissions: bailleurPermissionEnum('bailleur_permissions').array().notNull().default(sql`ARRAY[]::bailleur_permission[]`),
    similarAccommodationAlertsEnabled: boolean('similar_accommodation_alerts_enabled').notNull().default(true),
    favoriteAlertsEnabled: boolean('favorite_alerts_enabled').notNull().default(true),
    // Infos étudiant (nullable : les comptes existants ne les ont pas → détection profil incomplet)
    phone: text('phone'),
    birthdate: date('birthdate', { mode: 'string' }), // 'YYYY-MM-DD'
    scholarshipStatus: scholarshipStatusEnum('scholarship_status'),
    scholarshipType: scholarshipTypeEnum('scholarship_type'),
    isWorkStudy: boolean('is_work_study'),
    studyInstitution: text('study_institution'),
    studyYear: studyYearEnum('study_year'),
    applicationScopeRestricted: boolean('application_scope_restricted').notNull().default(false),
    banned: boolean('banned').notNull().default(false),
    banReason: text('ban_reason'),
    banExpires: timestamp('ban_expires', { withTimezone: true }),
  },
  (t) => [index('user_owner_id_idx').on(t.ownerId)],
)

export const session = pgTable(
  'session',
  {
    id: text().primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    token: text().notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    impersonatedBy: text('impersonated_by'),
  },
  (t) => [index('session_user_id_created_at_idx').on(t.userId, t.createdAt)],
)

export const account = pgTable('account', {
  id: text().primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  accountId: text('account_id').notNull(),
  issuer: text(),
  providerId: text('provider_id').notNull(),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  accessTokenExpiresAt: timestamp('access_token_expires_at', { withTimezone: true }),
  refreshTokenExpiresAt: timestamp('refresh_token_expires_at', { withTimezone: true }),
  scope: text(),
  idToken: text('id_token'),
  password: text(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export const verification = pgTable('verification', {
  id: text().primaryKey(),
  identifier: text().notNull(),
  value: text().notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

/**
 * Compteurs du limiteur de débit de Better Auth (`rateLimit.storage: 'database'`). En mémoire, chaque
 * container web tenait les siens : les limites valaient 4 fois leur valeur et repartaient à zéro à
 * chaque déploiement.
 */
export const rateLimit = pgTable(
  'rate_limit',
  {
    id: text().primaryKey(),
    key: text().notNull().unique(),
    count: integer().notNull(),
    lastRequest: bigint('last_request', { mode: 'number' }).notNull(),
  },
  // Better Auth élague lui-même les compteurs expirés (`DELETE … WHERE last_request < …`).
  (t) => [index('rate_limit_last_request_idx').on(t.lastRequest)],
)
