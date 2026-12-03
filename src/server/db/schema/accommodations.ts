import { bigint, boolean, index, integer, pgEnum, pgTable, text, timestamp, unique, varchar } from 'drizzle-orm/pg-core'
import { user } from './auth'
import { owners } from './owners'

export const targetAudienceEnum = pgEnum('target_audience', [
  'etudiants',
  'mixte-etudiants-jeunes-actifs',
  'diffus-etudiants',
  'diffus-mixte-etudiants-jeunes-actifs',
])

export const applicationsSuspensionReasonEnum = pgEnum('applications_suspension_reason', [
  'manual',
  'unprocessed_applications',
  'stale_availability',
])

export const accommodations = pgTable(
  'accommodation',
  {
    id: bigint({ mode: 'number' }).primaryKey().generatedByDefaultAsIdentity(),
    name: varchar({ length: 200 }).notNull(),
    slug: varchar({ length: 255 }).notNull().unique(),
    description: text(),
    tagline: text(),
    locationAndProximity: text('location_and_proximity'),
    servicesAndEquipment: text('services_and_equipment'),
    receptionAndContact: text('reception_and_contact'),
    practicalInfo: text('practical_info'),
    otherInformation: text('other_information'),
    residenceType: varchar('residence_type', { length: 100 }),
    targetAudience: targetAudienceEnum('target_audience'),
    published: boolean().notNull(),

    // Apartment counts
    nbTotalApartments: integer('nb_total_apartments'),
    nbAccessibleApartments: integer('nb_accessible_apartments'),
    nbColivingApartments: integer('nb_coliving_apartments'),
    // Denormalized availability aggregate (NULL when every typology availability is unknown,
    // so the search ordering can keep "unknown availability" distinct from "0 available").
    nbAvailableApartments: integer('nb_available_apartments'),

    // Pricing — denormalized aggregates over the typology child rows (for the search price slider).
    // Per-typology prices/surfaces/counts/availability live in `accommodation_typology`.
    priceMin: integer('price_min'),
    priceMax: integer('price_max'),

    // Amenities
    laundryRoom: boolean('laundry_room'),
    commonAreas: boolean('common_areas'),
    bikeStorage: boolean('bike_storage'),
    parking: boolean('parking'),
    secureAccess: boolean('secure_access'),
    residenceManager: boolean('residence_manager'),
    kitchenType: varchar('kitchen_type', { length: 50 }),
    desk: boolean('desk'),
    cookingPlates: boolean('cooking_plates'),
    microwave: boolean('microwave'),
    refrigerator: boolean('refrigerator'),
    wifi: boolean('wifi'),
    bathroom: varchar('bathroom', { length: 50 }),
    acceptWaitingList: boolean('accept_waiting_list'),
    // Réglage gestionnaire : demandes de contact refusées au-delà de MAX_APPLICANT_AGE (FJT, résidences jeunes actifs).
    rejectsOverMaxAge: boolean('rejects_over_max_age').notNull().default(false),
    acceptsApplications: boolean('accepts_applications').notNull().default(true),
    applicationsSuspendedAt: timestamp('applications_suspended_at', { withTimezone: true }),
    applicationsSuspendedById: text('applications_suspended_by_id').references(() => user.id, { onDelete: 'set null' }),
    applicationsSuspensionReason: applicationsSuspensionReasonEnum('applications_suspension_reason'),
    unprocessedApplicationsWarnedAt: timestamp('unprocessed_applications_warned_at', { withTimezone: true }),
    staleAvailabilityWarnedAt: timestamp('stale_availability_warned_at', { withTimezone: true }),
    // Disponibilités vidées par la remise à zéro automatique et pas ressaisies depuis.
    availabilityResetAt: timestamp('availability_reset_at', { withTimezone: true }),
    // Fin du dernier préavis resté sans mise à jour : le compteur de 30 jours repart de là.
    availabilityReminderExpiredAt: timestamp('availability_reminder_expired_at', { withTimezone: true }),
    scholarshipHoldersPriority: boolean('scholarship_holders_priority'),
    socialHousingRequired: boolean('social_housing_required'),

    // Media/URLs
    rentalChargesDetails: text('rental_charges_details'),
    imagesUrls: text('images_urls').array(),
    externalUrl: varchar('external_url', { length: 255 }),
    virtualTourUrl: text('virtual_tour_url'),
    externalReference: varchar('external_reference', { length: 255 }),
    phoneNumber: varchar('phone_number', { length: 10 }),

    // Relations
    ownerId: bigint('owner_id', { mode: 'number' }).references(() => owners.id),

    // Timestamps
    createdAt: timestamp('created_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }),
  },
  (t) => [
    index('accommodation_owner_id_idx').on(t.ownerId),
    index('accommodation_published_idx').on(t.published),
    unique('unique_owner_external_reference').on(t.ownerId, t.externalReference),
  ],
)
