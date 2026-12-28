import * as Sentry from '@sentry/nextjs'
import { TRPCError } from '@trpc/server'
import { and, asc, desc, eq, exists, gt, ilike, inArray, ne, or, type SQL, sql } from 'drizzle-orm'
import type { PgColumn } from 'drizzle-orm/pg-core'
import { SignJWT } from 'jose'
import { z } from 'zod'
import { EContactSource, ZContactSource } from '~/enums/contact-source'
import { A_RAPPELER_STATUS, EContactStatus, ZContactStatus } from '~/enums/contact-status'
import { EOwnerContactMode, ZOwnerContactMode } from '~/enums/owner-contact-mode'
import type { EStudyYear } from '~/enums/study-year'
import type { TAccommodationSelection } from '~/schemas/accommodations/accommodation-selection'
import { getTypologyLabel } from '~/schemas/accommodations/typology'
import { DESCRIPTION_SECTION_KEYS, ZUpdateResidenceForm } from '~/schemas/accommodations/update-residence'
import { ZUpdateResidenceList } from '~/schemas/accommodations/update-residence-list'
import type { TBailleurAccommodationScope } from '~/schemas/bailleur-users/accommodation-scope'
import {
  GESTIONNAIRE_PERMISSIONS_REQUIRED,
  gestionnairePermissionsAreUsable,
  zCreateBailleurUser,
  zUpdateBailleurUser,
} from '~/schemas/bailleur-users/bailleur-user-form'
import { ZSaveContactReceptionSettings } from '~/schemas/contacts/contact-reception-settings'
import { confirmAnnualRentsIfActive } from '~/server/annual-update/service'
import { checkAccommodationAccess } from '~/server/bailleur/accommodation-access'
import {
  type AccommodationScope,
  findScopedApplicationForTenant,
  getAccommodationScope,
  scopeAccommodationIdCondition,
  scopeHasAnyAccommodation,
} from '~/server/bailleur/accommodation-scope'
import {
  assertAdministratorSlotAvailable,
  assertNotLastAdministrator,
  LAST_ADMINISTRATOR_MESSAGE,
} from '~/server/bailleur/administrator-limit'
import {
  notifyApplicationsManagementGranted,
  notifyApplicationsSuspended,
  notifyContactModeActivated,
  notifyContactModeDeactivated,
  notifyContactRequestNotRetained,
  notifyContactResidencesUpdated,
  readManagedResidences,
} from '~/server/bailleur/application-notifications'
import { receptionState } from '~/server/bailleur/applications-open'
import { confirmAvailability, listAvailabilityToConfirm } from '~/server/bailleur/availability-confirmation'
import { createResidence, sanitizeSection, ZCreateResidenceInput } from '~/server/bailleur/create-residence'
import { getOwnerForUser } from '~/server/bailleur/get-owner-for-user'
import { resumeIfResolved } from '~/server/bailleur/inactivity-suspension'
import {
  BAILLEUR_ROLES,
  type BailleurPermission,
  type BailleurRole,
  canEditOwnAccount,
  canGrantApplicationsPermission,
  hasUsableGestionnairePermissions,
  isBailleurAdministrator,
  nextApplicationsPermissions,
  sanitizeGestionnairePermissions,
} from '~/server/bailleur/permissions'
import { nextManagerAssignment, type StoredScope } from '~/server/bailleur/reception-assignment'
import { inReceptionList } from '~/server/bailleur/reception-list'
import {
  CONTACT_BIRTHDATE_SQL,
  CONTACT_SCHOLARSHIP_STATUS_SQL,
  CONTACT_STUDENT_NAME_SQL,
  CONTACT_STUDY_YEAR_SQL,
  CONTACT_WORK_STUDY_SQL,
  contactStudentName,
  DOSSIER_FACILE_STUDENT_NAME_SQL,
  dossierFacileStudentName,
  parseStudyYear,
} from '~/server/candidatures/student-identity'
import {
  findVisibleApplication,
  findVisibleContactRequest,
  visibleContactRequest,
  visibleDossierFacileApplication,
} from '~/server/candidatures/visibility'
import { db } from '~/server/db'
import { deleteFile, keyFromPublicUrl } from '~/server/services/s3'
import { ZStatisticsPeriod } from '~/server/statistics/accommodation-stats'
import { emptyContactStats, getContactStatsForUser } from '~/server/statistics/contact-stats'

type DbTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0]

import { accommodationAddresses } from '~/server/db/schema/accommodation-addresses'
import { accommodationTypologies } from '~/server/db/schema/accommodation-typologies'
import { accommodations } from '~/server/db/schema/accommodations'
import { user } from '~/server/db/schema/auth'
import { bailleurAccommodationScopes } from '~/server/db/schema/bailleur-accommodation-scopes'
import { cities } from '~/server/db/schema/cities'
import { contactRequests } from '~/server/db/schema/contacts'
import { departments } from '~/server/db/schema/departments'
import { dossierFacileApplications, dossierFacileDocuments, dossierFacileTenants } from '~/server/db/schema/dossier-facile'
import { owners } from '~/server/db/schema/owners'
import { persistTypologies, typologyAggregates, typologyDraft } from '~/server/lib/typologies'
import { classifyActions, computeDiff } from '~/server/services/accommodation-diff'
import { logActivity } from '~/server/services/activity-logger'
import { triggerAlertDetection } from '~/server/services/alert-detection-trigger'
import { sendOwnerWelcomeEmail, syncBrevoDataUpdated, syncBrevoOwnerAdministrator } from '~/server/services/brevo'
import { computeTypologyDiff } from '~/server/services/typology-diff'
import { geocodeAddress } from '~/server/trpc/utils/accommodation-helpers'
import { resolveCityId } from '~/server/trpc/utils/resolve-city'
import { getJwtSecret } from '~/server/utils/jwt-secret'
import { isDossierFacileSelectable } from '~/utils/feature-flags'
import { normalizeAccommodationName } from '~/utils/normalize-accommodation-name'
import { sanitizeHTML } from '~/utils/sanitize-html'
import { bailleurAdministratorProcedure, bailleurProcedure, createTRPCRouter, ownerProcedure } from '../init'
import { priceMaxComputed, rowsToAccommodationDTOs } from './accommodations'

// Somme des disponibilités (tous types d'appartement) d'une résidence.
// Agrégat dénormalisé maintenu sur l'accommodation (détail par typologie dans `accommodation_typology`).
const DISPONIBILITES_SQL = sql<number>`coalesce(${accommodations.nbAvailableApartments}, 0)::int`

// La règle « dossier validé » et la fenêtre de rétention sont réunies dans
// `visibleDossierFacileApplication` (src/server/candidatures/visibility.ts).

const hasVisibleRequestSql = (contactMode: EOwnerContactMode): SQL => {
  if (contactMode === EOwnerContactMode.CONTACTS) {
    return exists(
      db
        .select({ one: sql`1` })
        .from(contactRequests)
        .where(and(eq(contactRequests.accommodationId, accommodations.id), visibleContactRequest())),
    )
  }
  if (contactMode === EOwnerContactMode.DOSSIER_FACILE) {
    return exists(
      db
        .select({ one: sql`1` })
        .from(dossierFacileApplications)
        .innerJoin(dossierFacileTenants, eq(dossierFacileApplications.tenantId, dossierFacileTenants.id))
        .where(and(eq(dossierFacileApplications.accommodationSlug, accommodations.slug), visibleDossierFacileApplication())),
    )
  }
  return sql`false`
}

function assertPermissionsMatchContactMode(permissions: BailleurPermission[], contactMode: EOwnerContactMode) {
  if (permissions.includes('manage_applications') && !canGrantApplicationsPermission(contactMode)) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: "L'autorisation Gestion des candidats requiert d'avoir choisi un parcours de candidature",
    })
  }
}

type ModerationTarget = { name: string; firstname: string; lastname: string }

const moderationTargetName = (target: ModerationTarget) => `${target.firstname} ${target.lastname}`.trim() || target.name

/** Liste lisible, pour le journal d'activité, des gestionnaires qui peuvent modérer les candidatures. */
function moderationManagerNames<T extends ModerationTarget>(targets: T[], permissionsOf: (target: T) => BailleurPermission[]): string {
  return targets
    .filter((t) => permissionsOf(t).includes('manage_applications'))
    .map(moderationTargetName)
    .join(', ')
}

const permissionsKey = (permissions: BailleurPermission[]) => [...permissions].sort().join(',')

/** Résidences du bailleur ouvertes aux candidatures, bornées au périmètre du lecteur. */
async function readEligibleResidences(ownerId: number, scope: AccommodationScope) {
  return db
    .select({ id: accommodations.id, name: accommodations.name })
    .from(accommodations)
    .where(and(eq(accommodations.ownerId, ownerId), inReceptionList(), scopeAccommodationIdCondition(scope)))
    .orderBy(asc(accommodations.name))
}

async function writeEligibleResidences(tx: DbTransaction, ownerId: number, scope: AccommodationScope, selection: TAccommodationSelection) {
  const inScope = and(eq(accommodations.ownerId, ownerId), scopeAccommodationIdCondition(scope))

  if (selection.mode === 'all') {
    await tx
      .update(accommodations)
      .set({ acceptsApplications: true })
      .where(and(inScope, eq(accommodations.published, true)))
    return
  }

  const ids = selection.accommodationIds
  if (new Set(ids).size !== ids.length) {
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'Une résidence apparait plusieurs fois dans la selection' })
  }

  if (ids.length > 0) {
    const reachable = await tx
      .select({ id: accommodations.id })
      .from(accommodations)
      .where(and(inScope, inArray(accommodations.id, ids)))
    if (reachable.length !== ids.length) {
      throw new TRPCError({ code: 'BAD_REQUEST', message: "Une residence selectionnee n'est pas accessible" })
    }
  }

  const publishedInScope = and(inScope, eq(accommodations.published, true))
  await tx.update(accommodations).set({ acceptsApplications: false }).where(publishedInScope)
  if (ids.length > 0) {
    await tx
      .update(accommodations)
      .set({ acceptsApplications: true })
      .where(and(publishedInScope, inArray(accommodations.id, ids)))
  }
}

const ALL_ACCOMMODATIONS: AccommodationScope = { kind: 'all' }

type OwnerGestionnaire = Awaited<ReturnType<typeof readOwnerGestionnaires>>[number]

async function readOwnerGestionnaires(ownerId: number) {
  const rows = await db
    .select({
      id: user.id,
      name: user.name,
      firstname: user.firstname,
      lastname: user.lastname,
      bailleurPermissions: user.bailleurPermissions,
      applicationScopeRestricted: user.applicationScopeRestricted,
    })
    .from(user)
    .where(and(eq(user.ownerId, ownerId), eq(user.role, 'owner'), eq(user.bailleurRole, 'gestionnaire')))
    .orderBy(user.firstname, user.lastname)

  const restrictedIds = rows.filter((r) => r.applicationScopeRestricted).map((r) => r.id)
  const scopeRows =
    restrictedIds.length > 0
      ? await db
          .select({ userId: bailleurAccommodationScopes.userId, accommodationId: bailleurAccommodationScopes.accommodationId })
          .from(bailleurAccommodationScopes)
          .innerJoin(accommodations, eq(accommodations.id, bailleurAccommodationScopes.accommodationId))
          .where(and(inArray(bailleurAccommodationScopes.userId, restrictedIds), eq(accommodations.ownerId, ownerId)))
      : []

  return rows.map(({ applicationScopeRestricted, ...rest }) => {
    const scope: StoredScope = applicationScopeRestricted
      ? { restricted: true, accommodationIds: scopeRows.filter((s) => s.userId === rest.id).map((s) => s.accommodationId) }
      : { restricted: false }
    return { ...rest, scope }
  })
}

const isAssignedToResidence = (gestionnaire: OwnerGestionnaire, accommodationId: number) =>
  gestionnaire.bailleurPermissions.includes('manage_applications') &&
  (!gestionnaire.scope.restricted || gestionnaire.scope.accommodationIds.includes(accommodationId))

const describeEligibleResidences = (rows: Array<{ name: string }>) => rows.map((r) => r.name).join(', ') || 'Aucune résidence'

/**
 * Un périmètre candidats restreint ne vise que des résidences ouvertes aux candidatures : une résidence
 * fermée y est refusée, sauf si l'administrateur a confirmé son ouverture.
 */
async function openScopeResidences(tx: DbTransaction, ownerId: number, scope: TBailleurAccommodationScope, confirmed: boolean) {
  if (scope.mode !== 'restricted' || scope.accommodationIds.length === 0) return 0

  const closed = await tx
    .select({ id: accommodations.id })
    .from(accommodations)
    .where(
      and(
        eq(accommodations.ownerId, ownerId),
        inArray(accommodations.id, scope.accommodationIds),
        eq(accommodations.published, true),
        eq(accommodations.acceptsApplications, false),
      ),
    )
  if (closed.length === 0) return 0
  if (!confirmed) {
    throw new TRPCError({
      code: 'BAD_REQUEST',
      message: 'Certaines résidences sélectionnées ne reçoivent pas de candidatures : confirmez leur ouverture',
    })
  }

  await tx
    .update(accommodations)
    .set({ acceptsApplications: true })
    .where(
      inArray(
        accommodations.id,
        closed.map((r) => r.id),
      ),
    )
  return closed.length
}

async function reportOpenedResidences(
  actor: { id: string; name: string },
  owner: { id: number; name: string },
  before: Array<{ id: number; name: string }>,
) {
  const after = await readEligibleResidences(owner.id, ALL_ACCOMMODATIONS)
  await logActivity({
    userId: actor.id,
    userName: actor.name,
    ownerId: owner.id,
    ownerName: owner.name,
    entityType: 'owner',
    entityId: String(owner.id),
    entityName: owner.name,
    action: 'owner.application_residences_updated',
    metadata: { diff: { applicationResidences: { old: describeEligibleResidences(before), new: describeEligibleResidences(after) } } },
  })
  await notifyContactResidencesUpdated({ owner: { id: owner.id, name: owner.name }, before, after })
}

type ApplicationScopeWrite = {
  userId: string
  ownerId: number
  bailleurRole: BailleurRole
  scope: TBailleurAccommodationScope
}

async function writeApplicationScope(tx: DbTransaction, { userId, ownerId, bailleurRole, scope }: ApplicationScopeWrite) {
  if (bailleurRole === 'administrator') {
    if (scope.mode === 'restricted') {
      throw new TRPCError({ code: 'BAD_REQUEST', message: 'Un administrateur accède à toutes les résidences' })
    }
    await tx.update(user).set({ applicationScopeRestricted: false }).where(eq(user.id, userId))
    await tx.delete(bailleurAccommodationScopes).where(eq(bailleurAccommodationScopes.userId, userId))
    return
  }

  if (scope.mode === 'all') {
    await tx.update(user).set({ applicationScopeRestricted: false }).where(eq(user.id, userId))
    await tx.delete(bailleurAccommodationScopes).where(eq(bailleurAccommodationScopes.userId, userId))
    return
  }

  const ids = scope.accommodationIds
  if (new Set(ids).size !== ids.length) {
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'Une résidence apparait plusieurs fois dans la selection' })
  }

  if (ids.length > 0) {
    const owned = await tx
      .select({ id: accommodations.id })
      .from(accommodations)
      .where(and(eq(accommodations.ownerId, ownerId), inArray(accommodations.id, ids)))
    if (owned.length !== ids.length) {
      throw new TRPCError({ code: 'BAD_REQUEST', message: "Une residence selectionnee n'appartient pas a ce bailleur" })
    }
  }

  await tx.update(user).set({ applicationScopeRestricted: true }).where(eq(user.id, userId))
  await tx.delete(bailleurAccommodationScopes).where(eq(bailleurAccommodationScopes.userId, userId))
  if (ids.length > 0) {
    await tx.insert(bailleurAccommodationScopes).values(ids.map((accommodationId) => ({ userId, accommodationId })))
  }
}

/** Lit le périmètre tel qu'il est stocké, pour le diff du journal et pour `users.getById`. */
async function readApplicationScope(userId: string) {
  const [usr] = await db.select({ restricted: user.applicationScopeRestricted }).from(user).where(eq(user.id, userId))
  if (!usr?.restricted) return { mode: 'all' as const, accommodations: [] as Array<{ id: number; name: string }> }

  const rows = await db
    .select({ id: accommodations.id, name: accommodations.name })
    .from(bailleurAccommodationScopes)
    .innerJoin(accommodations, eq(accommodations.id, bailleurAccommodationScopes.accommodationId))
    .where(eq(bailleurAccommodationScopes.userId, userId))
    .orderBy(asc(accommodations.name))

  return { mode: 'restricted' as const, accommodations: rows }
}

const describeApplicationScope = (scope: { mode: 'all' | 'restricted'; accommodations: Array<{ name: string }> }) =>
  scope.mode === 'all' ? 'Toutes les résidences' : scope.accommodations.map((a) => a.name).join(', ') || 'Aucune résidence'

async function assertOwnsAccommodation(userId: string, accommodationWhere: SQL) {
  const access = await checkAccommodationAccess(userId, accommodationWhere)
  if (access === 'not_found') throw new TRPCError({ code: 'NOT_FOUND', message: 'Accommodation not found' })
  if (access === 'forbidden') throw new TRPCError({ code: 'FORBIDDEN', message: 'You do not own this accommodation' })
}

const verifyOwnerAccess = (userId: string, accommodationSlug: string) =>
  assertOwnsAccommodation(userId, eq(accommodations.slug, accommodationSlug))

const verifyOwnerAccessById = (userId: string, accommodationId: number) =>
  assertOwnsAccommodation(userId, eq(accommodations.id, accommodationId))

async function logContactModeration(
  actor: { id: string; name: string },
  accommodationWhere: SQL,
  entity: { type: 'contact_request' | 'dossier_facile_application'; id: string },
  status: { old: EContactStatus; new: EContactStatus },
) {
  if (status.old === status.new) return
  const [residence] = await db
    .select({ name: accommodations.name, slug: accommodations.slug, ownerId: owners.id, ownerName: owners.name })
    .from(accommodations)
    .leftJoin(owners, eq(owners.id, accommodations.ownerId))
    .where(accommodationWhere)
  if (!residence) return
  await logActivity({
    userId: actor.id,
    userName: actor.name,
    action: 'contact.status_updated',
    entityType: entity.type,
    entityId: entity.id,
    entityName: residence.name,
    ownerId: residence.ownerId ?? undefined,
    ownerName: residence.ownerName ?? undefined,
    metadata: { slug: residence.slug, diff: { contactStatus: status } },
  })
}

const isPermutation = (current: string[], next: string[]) =>
  current.length === next.length && new Set(next).size === next.length && next.every((url) => current.includes(url))

type TResidenceAddressInput = { address: string; city: string; postalCode: string }

const sameAddressText = (a: { address: string | null; postalCode: string }, b: TResidenceAddressInput) =>
  (a.address ?? '').trim().toLowerCase() === b.address.trim().toLowerCase() && a.postalCode.trim() === b.postalCode.trim()

/** Un code postal couvre souvent plusieurs communes (91400 : Orsay, Saclay…) : la commune compte aussi. */
const sameCity = (current: number | null, next: number | null) => current === null || next === null || current === next

/**
 * Prépare les adresses d'une résidence avant de les réécrire. Le formulaire renvoie toujours toutes
 * les adresses, même quand seul un autre champ change : les regéocoder à chaque enregistrement
 * exposait la position à chaque indisponibilité du géocodeur (résidence sortie de la carte, de la
 * recherche et des alertes). Une adresse inchangée (rue, code postal et commune) garde donc ses
 * coordonnées sans appel au géocodeur ; une adresse modifiée dont le géocodage échoue garde celles
 * de l'adresse qu'elle remplace si elle reste dans la même commune et le même code postal.
 */
async function resolveResidenceAddresses(
  accommodationId: number,
  inputAddresses: TResidenceAddressInput[],
): Promise<(typeof accommodationAddresses.$inferInsert)[]> {
  const existing = await db
    .select({
      address: accommodationAddresses.address,
      postalCode: accommodationAddresses.postalCode,
      cityId: accommodationAddresses.cityId,
      geomEwkt: sql<string | null>`ST_AsEWKT(${accommodationAddresses.geom})`,
    })
    .from(accommodationAddresses)
    .where(eq(accommodationAddresses.accommodationId, accommodationId))
    .orderBy(desc(accommodationAddresses.isMain), asc(accommodationAddresses.id))

  const geomFrom = (ewkt: string) => sql`ST_GeomFromEWKT(${ewkt})`

  return Promise.all(
    inputAddresses.map(async (addr, i) => {
      const cityId = await resolveCityId(addr.postalCode, addr.city)
      const values: typeof accommodationAddresses.$inferInsert = {
        accommodationId,
        isMain: i === 0,
        address: addr.address,
        postalCode: addr.postalCode,
        cityId,
      }
      const unchanged = existing.find((row) => row.geomEwkt && sameAddressText(row, addr) && sameCity(row.cityId, cityId))
      if (unchanged?.geomEwkt) {
        values.cityId = cityId ?? unchanged.cityId
        ;(values as Record<string, unknown>).geom = geomFrom(unchanged.geomEwkt)
        return values
      }

      const coords = await geocodeAddress(addr.address, addr.city, addr.postalCode)
      const replaced = existing[i]
      const keepsReplacedPoint =
        replaced?.geomEwkt && replaced.postalCode.trim() === addr.postalCode.trim() && sameCity(replaced.cityId, cityId)
      if (coords && !coords.approximate) {
        ;(values as Record<string, unknown>).geom = sql`ST_SetSRID(ST_MakePoint(${coords.lon}, ${coords.lat}), 4326)`
      } else if (keepsReplacedPoint && replaced?.geomEwkt) {
        ;(values as Record<string, unknown>).geom = geomFrom(replaced.geomEwkt)
      } else if (coords) {
        // BAN indisponible et rien à conserver : le centre de la commune plutôt qu'une résidence invisible.
        ;(values as Record<string, unknown>).geom = sql`ST_SetSRID(ST_MakePoint(${coords.lon}, ${coords.lat}), 4326)`
      }
      return values
    }),
  )
}

async function verifyOwnership(slug: string, userId: string) {
  const usr = await db.query.user.findFirst({
    where: eq(user.id, userId),
    with: { owner: true },
  })

  const isAdmin = usr?.role === 'admin'

  if (!isAdmin) {
    const owner = usr?.owner ?? null
    if (!owner) {
      throw new TRPCError({ code: 'FORBIDDEN', message: 'No owner record for this user' })
    }

    const [accommodation] = await db
      .select({ id: accommodations.id })
      .from(accommodations)
      .where(and(eq(accommodations.slug, slug), eq(accommodations.ownerId, owner.id)))
      .limit(1)

    if (!accommodation) {
      throw new TRPCError({ code: 'NOT_FOUND', message: 'Accommodation not found or not owned by you' })
    }

    return { owner, accommodationId: accommodation.id }
  }

  // Admin: find accommodation without ownership check
  const [accommodation] = await db
    .select({ id: accommodations.id, ownerId: accommodations.ownerId })
    .from(accommodations)
    .where(eq(accommodations.slug, slug))
    .limit(1)

  if (!accommodation) {
    throw new TRPCError({ code: 'NOT_FOUND', message: 'Accommodation not found' })
  }

  // Resolve the accommodation's owner for the return value
  const owner = accommodation.ownerId ? await db.query.owners.findFirst({ where: eq(owners.id, accommodation.ownerId) }) : null

  return { owner: owner ?? usr?.owner ?? null, accommodationId: accommodation.id }
}

const PAGE_SIZE = 20

/** Plafond du sélecteur de périmètre ; au-delà, l'UI invite à affiner la recherche. */
const SCOPE_RESIDENCES_LIMIT = 2000

const accommodationSelectFields = {
  id: accommodations.id,
  name: accommodations.name,
  slug: accommodations.slug,
  description: accommodations.description,
  rentalChargesDetails: accommodations.rentalChargesDetails,
  address: accommodationAddresses.address,
  city: cities.name,
  citySlug: cities.slug,
  postalCode: accommodationAddresses.postalCode,
  residenceType: accommodations.residenceType,
  targetAudience: accommodations.targetAudience,
  published: accommodations.published,
  nbTotalApartments: accommodations.nbTotalApartments,
  nbAccessibleApartments: accommodations.nbAccessibleApartments,
  nbColivingApartments: accommodations.nbColivingApartments,
  priceMin: accommodations.priceMin,
  priceMaxComputed,
  acceptWaitingList: accommodations.acceptWaitingList,
  acceptsApplications: accommodations.acceptsApplications,
  scholarshipHoldersPriority: accommodations.scholarshipHoldersPriority,
  socialHousingRequired: accommodations.socialHousingRequired,
  wifi: accommodations.wifi,
  imagesUrls: accommodations.imagesUrls,
  externalUrl: accommodations.externalUrl,
  virtualTourUrl: accommodations.virtualTourUrl,
  updatedAt: accommodations.updatedAt,
  ownerName: owners.name,
  ownerUrl: owners.url,
  lat: sql<number>`ST_Y(${accommodationAddresses.geom}::geometry)`,
  lng: sql<number>`ST_X(${accommodationAddresses.geom}::geometry)`,
} as const

const CONTACTED_STATUSES: readonly EContactStatus[] = [EContactStatus.CONTACTE, EContactStatus.LOGEMENT_ATTRIBUE]

const contactedAtPatch = (status: EContactStatus, column: PgColumn, now: Date) =>
  CONTACTED_STATUSES.includes(status) ? { contactedAt: sql`coalesce(${column}, ${now.toISOString()}::timestamptz)` } : {}

export const bailleurRouter = createTRPCRouter({
  list: ownerProcedure
    .input(
      z.object({
        page: z.number().default(1),
        search: z.string().optional(),
        hasAvailability: z.boolean().optional(),
        ownerId: z.number().optional(),
      }),
    )
    .query(async ({ ctx, input }) => {
      const userId = ctx.session.user.id
      const owner = await getOwnerForUser(userId, input.ownerId)

      if (!owner) {
        return {
          count: 0,
          pageSize: PAGE_SIZE,
          next: null,
          previous: null,
          minPrice: null,
          maxPrice: null,
          results: [],
        }
      }

      const conditions = [eq(accommodations.ownerId, owner.id)]

      if (input.search && input.search.length >= 3) {
        // Search joins through addresses to match city name
        conditions.push(or(ilike(accommodations.name, `%${input.search}%`), ilike(cities.name, `%${input.search}%`))!)
      }

      if (input.hasAvailability) {
        conditions.push(gt(accommodations.nbAvailableApartments, 0))
      }

      const where = and(...conditions)
      const offset = (input.page - 1) * PAGE_SIZE

      const [countResult, priceBounds, results] = await Promise.all([
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(accommodations)
          .innerJoin(
            accommodationAddresses,
            and(eq(accommodationAddresses.accommodationId, accommodations.id), eq(accommodationAddresses.isMain, true)),
          )
          .innerJoin(cities, eq(accommodationAddresses.cityId, cities.id))
          .where(where),
        db
          .select({
            minPrice: sql<number | null>`MIN(${accommodations.priceMin})`,
            maxPrice: sql<number | null>`MAX(${priceMaxComputed})`,
          })
          .from(accommodations)
          .innerJoin(
            accommodationAddresses,
            and(eq(accommodationAddresses.accommodationId, accommodations.id), eq(accommodationAddresses.isMain, true)),
          )
          .innerJoin(cities, eq(accommodationAddresses.cityId, cities.id))
          .where(where),
        db
          .select({ ...accommodationSelectFields, hasVisibleContacts: sql<boolean>`${hasVisibleRequestSql(owner.contactMode)}` })
          .from(accommodations)
          .innerJoin(
            accommodationAddresses,
            and(eq(accommodationAddresses.accommodationId, accommodations.id), eq(accommodationAddresses.isMain, true)),
          )
          .innerJoin(cities, eq(accommodationAddresses.cityId, cities.id))
          .leftJoin(owners, eq(accommodations.ownerId, owners.id))
          .where(where)
          .orderBy(accommodations.name)
          .limit(PAGE_SIZE)
          .offset(offset),
      ])

      const count = countResult[0]?.count ?? 0
      const totalPages = Math.ceil(count / PAGE_SIZE)

      return {
        count,
        pageSize: PAGE_SIZE,
        next: input.page < totalPages ? String(input.page + 1) : null,
        previous: input.page > 1 ? String(input.page - 1) : null,
        minPrice: priceBounds[0]?.minPrice != null ? Number(priceBounds[0].minPrice) : null,
        maxPrice: priceBounds[0]?.maxPrice != null ? Number(priceBounds[0].maxPrice) : null,
        results: (await rowsToAccommodationDTOs(results)).map((dto, index) => ({
          ...dto,
          acceptsApplications: results[index]?.acceptsApplications ?? false,
          hasVisibleContacts: results[index]?.hasVisibleContacts ?? false,
        })),
      }
    }),
  create: bailleurProcedure('manage_residences')
    .input(ZCreateResidenceInput)
    .mutation(({ ctx, input }) => createResidence(ctx.session.user, input)),

  update: bailleurProcedure('manage_residences')
    .input(z.object({ slug: z.string() }).merge(ZUpdateResidenceForm.omit({ imagesUrls: true })))
    .mutation(async ({ ctx, input }) => {
      const { slug, addresses: inputAddresses, typologies, ...fields } = input
      const { owner, accommodationId } = await verifyOwnership(slug, ctx.session.user.id)

      // Snapshot current state for diff
      const [snapshot] = await db.select().from(accommodations).where(eq(accommodations.slug, slug)).limit(1)

      // Les typologies vivent dans une table enfant : computeDiff ne les voit pas, il faut donc
      // photographier les lignes avant écriture pour pouvoir les comparer ensuite.
      const typologiesBefore =
        typologies === undefined
          ? []
          : await db.select().from(accommodationTypologies).where(eq(accommodationTypologies.accommodationId, accommodationId))

      const camelFields: Record<string, unknown> = { ...fields }
      if (typeof camelFields.name === 'string') {
        camelFields.name = normalizeAccommodationName(camelFields.name)
      }
      if (typeof camelFields.description === 'string') {
        camelFields.description = sanitizeHTML(camelFields.description)
      }
      if (typeof fields.tagline === 'string') camelFields.tagline = fields.tagline.trim() || null
      for (const key of DESCRIPTION_SECTION_KEYS) {
        if (typeof fields[key] === 'string') camelFields[key] = sanitizeSection(fields[key])
      }
      const userProvidedKeys = new Set(Object.keys(camelFields))
      const parentSet: Record<string, unknown> = { ...camelFields }

      // When typologies are provided, refresh the denormalized parent aggregates.
      if (typologies) {
        const aggregates = typologyAggregates(typologies)
        parentSet.nbTotalApartments = aggregates.nbTotalApartments
        parentSet.priceMin = aggregates.priceMin
        parentSet.priceMax = aggregates.priceMax
        parentSet.nbAvailableApartments = aggregates.nbAvailableApartments
      }

      const resolvedAddresses = inputAddresses === undefined ? undefined : await resolveResidenceAddresses(accommodationId, inputAddresses)

      parentSet.updatedAt = new Date()

      const updated = await db.transaction(async (tx) => {
        if (resolvedAddresses) {
          await tx.delete(accommodationAddresses).where(eq(accommodationAddresses.accommodationId, accommodationId))
          await tx.insert(accommodationAddresses).values(resolvedAddresses)
        }
        if (typologies)
          await persistTypologies(
            tx,
            accommodationId,
            typologies.map((t) => typologyDraft(t.type, t)),
            { updatedBy: ctx.session.user.id },
          )
        const [row] = await tx
          .update(accommodations)
          .set(parentSet)
          .where(eq(accommodations.slug, slug))
          .returning({ slug: accommodations.slug, name: accommodations.name })
        return row
      })

      if (snapshot) {
        const diff = {
          ...computeDiff(snapshot as Record<string, unknown>, camelFields, userProvidedKeys),
          ...(typologies === undefined
            ? {}
            : computeTypologyDiff(
                typologiesBefore,
                typologies.map((t) => typologyDraft(t.type, t)),
              )),
        }
        for (const { action, diff: actionDiff } of classifyActions(diff)) {
          await logActivity({
            userId: ctx.session.user.id,
            userName: ctx.session.user.name,
            action,
            entityType: 'accommodation',
            entityName: updated.name,
            ownerId: owner?.id,
            ownerName: owner?.name,
            metadata: { slug: updated.slug, diff: actionDiff },
          })
        }
      }

      // Les disponibilités sont portées par les typologies : on redéclenche la détection d'alertes
      // dès qu'un lot de typologies est fourni (superset sûr — la détection recompute de toute façon).
      if (typologies !== undefined) {
        await triggerAlertDetection([accommodationId])
        await resumeIfResolved(accommodationId)
      }

      await confirmAnnualRentsIfActive(accommodationId, ctx.session.user.id)

      return updated
    }),
  reorderImages: bailleurProcedure('manage_residences')
    .input(z.object({ slug: z.string(), imagesUrls: z.array(z.string()) }))
    .mutation(async ({ ctx, input }) => {
      const { owner, accommodationId } = await verifyOwnership(input.slug, ctx.session.user.id)

      const updated = await db.transaction(async (tx) => {
        const [current] = await tx
          .select({ imagesUrls: accommodations.imagesUrls, name: accommodations.name })
          .from(accommodations)
          .where(eq(accommodations.id, accommodationId))
          .for('update')
        const before = current?.imagesUrls ?? []
        if (!isPermutation(before, input.imagesUrls)) {
          throw new TRPCError({ code: 'BAD_REQUEST', message: 'La liste des photos ne correspond pas à celle de la résidence' })
        }
        await tx
          .update(accommodations)
          .set({ imagesUrls: input.imagesUrls, updatedAt: new Date() })
          .where(eq(accommodations.id, accommodationId))
        return { name: current.name, before }
      })

      await logActivity({
        userId: ctx.session.user.id,
        userName: ctx.session.user.name,
        action: 'accommodation.updated',
        entityType: 'accommodation',
        entityName: updated.name,
        ownerId: owner?.id,
        ownerName: owner?.name,
        metadata: { slug: input.slug, diff: { imagesUrls: { old: updated.before, new: input.imagesUrls } } },
      })

      return { imagesUrls: input.imagesUrls }
    }),
  removeImage: bailleurProcedure('manage_residences')
    .input(z.object({ slug: z.string(), imageUrl: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const { owner, accommodationId } = await verifyOwnership(input.slug, ctx.session.user.id)

      const updated = await db.transaction(async (tx) => {
        const [current] = await tx
          .select({ imagesUrls: accommodations.imagesUrls, name: accommodations.name })
          .from(accommodations)
          .where(eq(accommodations.id, accommodationId))
          .for('update')
        const before = current?.imagesUrls ?? []
        if (!before.includes(input.imageUrl)) {
          throw new TRPCError({ code: 'BAD_REQUEST', message: "Cette photo n'appartient pas à la résidence" })
        }
        const after = before.filter((url) => url !== input.imageUrl)
        await tx.update(accommodations).set({ imagesUrls: after, updatedAt: new Date() }).where(eq(accommodations.id, accommodationId))
        return { name: current.name, before, after }
      })

      const key = keyFromPublicUrl(input.imageUrl)
      if (key) await deleteFile(key).catch((error) => Sentry.captureException(error, { tags: { procedure: 'removeImage' } }))

      await logActivity({
        userId: ctx.session.user.id,
        userName: ctx.session.user.name,
        action: 'accommodation.updated',
        entityType: 'accommodation',
        entityName: updated.name,
        ownerId: owner?.id,
        ownerName: owner?.name,
        metadata: { slug: input.slug, diff: { imagesUrls: { old: updated.before, new: updated.after } } },
      })

      return { imagesUrls: updated.after }
    }),

  listAvailabilityToConfirm: bailleurProcedure('manage_residences').query(async ({ ctx }) => {
    const owner = await getOwnerForUser(ctx.session.user.id)
    if (!owner) return []
    return listAvailabilityToConfirm(owner.id, await getAccommodationScope(ctx.session.user.id))
  }),

  confirmAvailability: bailleurProcedure('manage_residences')
    .input(z.object({ all: z.boolean().optional(), ownerId: z.number().optional(), since: z.coerce.date().optional() }).optional())
    .mutation(async ({ ctx, input }) => {
      const owner = await getOwnerForUser(ctx.session.user.id, input?.ownerId)
      if (!owner) throw new TRPCError({ code: 'FORBIDDEN', message: 'Aucun bailleur associé à ce compte' })
      return confirmAvailability({
        owner,
        scope: await getAccommodationScope(ctx.session.user.id),
        user: { id: ctx.session.user.id, name: ctx.session.user.name },
        onlyWarned: !input?.all,
        notUpdatedSince: input?.since,
      })
    }),

  updateAvailability: bailleurProcedure('manage_residences')
    .input(z.object({ slug: z.string() }).merge(ZUpdateResidenceList))
    .mutation(async ({ ctx, input }) => {
      const { slug, availability } = input
      const { owner, accommodationId } = await verifyOwnership(slug, ctx.session.user.id)

      // Overlay the new availability onto the current typology rows by type, then recompute aggregates.
      const currentRows = await db
        .select()
        .from(accommodationTypologies)
        .where(eq(accommodationTypologies.accommodationId, accommodationId))
      const availByType = new Map(availability.map((a) => [a.type, a.nbAvailable]))

      // Validation serveur (miroir du client `createUpdateResidenceListSchema`) : la dispo ne peut
      // dépasser le total de la typologie, et une typologie sans total ne peut recevoir de dispo.
      const totalByType = new Map(currentRows.map((r) => [r.type, r.nbTotal]))
      for (const entry of availability) {
        if (entry.nbAvailable == null) continue
        const total = totalByType.get(entry.type) ?? null
        if (total == null) {
          throw new TRPCError({
            code: 'BAD_REQUEST',
            message: `Veuillez d'abord renseigner le nombre total de logements ${getTypologyLabel(entry.type)}`,
          })
        }
        if (entry.nbAvailable > total) {
          throw new TRPCError({
            code: 'BAD_REQUEST',
            message: `Le nombre de logements ${getTypologyLabel(entry.type)} disponibles ne peut pas être supérieur au nombre total (${total})`,
          })
        }
      }

      const newTypologies = currentRows.map((r) => ({
        type: r.type,
        priceMin: r.priceMin,
        priceMax: r.priceMax,
        superficieMin: r.superficieMin,
        superficieMax: r.superficieMax,
        nbTotal: r.nbTotal,
        nbAvailable: availByType.has(r.type) ? (availByType.get(r.type) ?? null) : r.nbAvailable,
        colocation: r.colocation,
      }))
      const aggregates = typologyAggregates(newTypologies)

      const updated = await db.transaction(async (tx) => {
        await persistTypologies(tx, accommodationId, newTypologies, { updatedBy: ctx.session.user.id, confirmAvailability: true })
        const [row] = await tx
          .update(accommodations)
          .set({
            nbTotalApartments: aggregates.nbTotalApartments,
            priceMin: aggregates.priceMin,
            priceMax: aggregates.priceMax,
            nbAvailableApartments: aggregates.nbAvailableApartments,
            updatedAt: new Date(),
          })
          .where(eq(accommodations.slug, slug))
          .returning({ slug: accommodations.slug, name: accommodations.name })
        return row
      })

      await logActivity({
        userId: ctx.session.user.id,
        userName: ctx.session.user.name,
        action: 'accommodation.availability_updated',
        entityType: 'accommodation',
        entityName: updated.name,
        ownerId: owner?.id,
        ownerName: owner?.name,
        metadata: { slug: updated.slug, diff: computeTypologyDiff(currentRows, newTypologies) },
      })

      // Sync Brevo : si toutes les résidences du owner ont au moins une dispo renseignée
      try {
        if (!owner) throw new Error('Owner introuvable pour la sync Brevo')

        const residencesWithoutAvailability = await db
          .select({ slug: accommodations.slug })
          .from(accommodations)
          .where(and(eq(accommodations.ownerId, owner.id), sql`${accommodations.nbAvailableApartments} IS NULL`))
          .limit(1)

        if (residencesWithoutAvailability.length === 0) {
          await syncBrevoDataUpdated(ctx.session.user.email)
        }
      } catch (err) {
        console.error('Erreur sync Brevo DATE_DERNIERE_MAJ_DONNEES', err)
      }

      await triggerAlertDetection([accommodationId])
      await resumeIfResolved(accommodationId)

      return updated
    }),

  listCandidatures: bailleurProcedure('manage_applications')
    .input(
      z.object({
        page: z.number().default(1),
        // `dossier_facile_application.status` porte les valeurs de `EContactStatus`.
        status: ZContactStatus.optional(),
        search: z.string().optional(),
        sort: z.enum(['date_desc', 'date_asc']).default('date_desc'),
      }),
    )
    .query(async ({ ctx, input }) => {
      const owner = await getOwnerForUser(ctx.session.user.id)

      if (!owner) {
        return { items: [], total: 0, page: input.page, pageSize: PAGE_SIZE }
      }

      const scope = await getAccommodationScope(ctx.session.user.id)
      const ownerAccommodations = await db
        .select({ slug: accommodations.slug })
        .from(accommodations)
        .where(and(eq(accommodations.ownerId, owner.id), scopeAccommodationIdCondition(scope)))

      const slugs = ownerAccommodations.map((a) => a.slug)

      if (slugs.length === 0) {
        return { items: [], total: 0, page: input.page, pageSize: PAGE_SIZE }
      }

      const conditions = [inArray(dossierFacileApplications.accommodationSlug, slugs), visibleDossierFacileApplication()!]

      if (input.status) {
        conditions.push(eq(dossierFacileApplications.status, input.status))
      }

      if (input.search && input.search.length >= 2) {
        conditions.push(or(ilike(user.name, `%${input.search}%`), ilike(accommodations.name, `%${input.search}%`))!)
      }

      const where = and(...conditions)
      const offset = (input.page - 1) * PAGE_SIZE
      const orderBy = input.sort === 'date_asc' ? asc(dossierFacileApplications.createdAt) : desc(dossierFacileApplications.createdAt)

      const [countResult, results] = await Promise.all([
        db
          .select({ count: sql<number>`count(*)::int` })
          .from(dossierFacileApplications)
          .leftJoin(dossierFacileTenants, eq(dossierFacileApplications.tenantId, dossierFacileTenants.id))
          .leftJoin(user, eq(dossierFacileTenants.userId, user.id))
          .leftJoin(accommodations, eq(dossierFacileApplications.accommodationSlug, accommodations.slug))
          .where(where),
        db
          .select({
            id: dossierFacileApplications.id,
            studentName: user.name,
            studentEmail: user.email,
            residence: accommodations.name,
            apartmentType: dossierFacileApplications.apartmentType,
            status: dossierFacileApplications.status,
            createdAt: dossierFacileApplications.createdAt,
            accommodationSlug: dossierFacileApplications.accommodationSlug,
          })
          .from(dossierFacileApplications)
          .leftJoin(dossierFacileTenants, eq(dossierFacileApplications.tenantId, dossierFacileTenants.id))
          .leftJoin(user, eq(dossierFacileTenants.userId, user.id))
          .leftJoin(accommodations, eq(dossierFacileApplications.accommodationSlug, accommodations.slug))
          .where(where)
          .orderBy(orderBy)
          .limit(PAGE_SIZE)
          .offset(offset),
      ])

      const total = countResult[0]?.count ?? 0

      return {
        items: results,
        total,
        page: input.page,
        pageSize: PAGE_SIZE,
      }
    }),

  getCandidature: bailleurProcedure('manage_applications')
    .input(z.object({ id: z.string().uuid() }))
    .query(async ({ ctx, input }) => {
      // Hors rétention ou dossier non validé, la candidature n'est pas consultable, même par URL directe.
      const application = await findVisibleApplication(input.id)
      if (!application) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Candidature not found' })
      }

      await verifyOwnerAccess(ctx.session.user.id, application.accommodationSlug)

      const [accommodation] = await db
        .select(accommodationSelectFields)
        .from(accommodations)
        .innerJoin(
          accommodationAddresses,
          and(eq(accommodationAddresses.accommodationId, accommodations.id), eq(accommodationAddresses.isMain, true)),
        )
        .innerJoin(cities, eq(accommodationAddresses.cityId, cities.id))
        .leftJoin(owners, eq(accommodations.ownerId, owners.id))
        .where(eq(accommodations.slug, application.accommodationSlug))
        .limit(1)

      if (!accommodation) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Accommodation not found' })
      }

      const tenantUser = await db.query.user.findFirst({
        where: eq(user.id, application.tenant.userId),
      })

      const tenantDocs = application.tenant.documents ?? []

      return {
        id: application.id,
        status: application.status,
        apartmentType: application.apartmentType,
        createdAt: application.createdAt,
        reviewedAt: application.reviewedAt,
        accommodationSlug: application.accommodationSlug,
        accommodationName: accommodation.name,
        studentName: dossierFacileStudentName(application.tenant, tenantUser),
        studentEmail: tenantUser?.email ?? null,
        studentPhone: tenantUser?.phone ?? null,
        studentBirthdate: tenantUser?.birthdate ?? null,
        scholarshipStatus: tenantUser?.scholarshipStatus ?? null,
        isWorkStudy: tenantUser?.isWorkStudy ?? null,
        studyInstitution: tenantUser?.studyInstitution ?? null,
        studyYear: parseStudyYear(tenantUser?.studyYear),
        dfTenantId: application.tenant.id,
        hasTenantUrl: !!application.tenant.url,
        hasPdfUrl: !!application.tenant.pdfUrl,
        tenantStatus: application.tenant.status,
        guarantorCount: application.tenant.guarantorCount ?? 0,
        documents: {
          tenant: tenantDocs.filter((d) => d.ownerType === 'tenant').map(({ url: _url, ...rest }) => rest),
          guarantor: tenantDocs.filter((d) => d.ownerType === 'guarantor').map(({ url: _url, ...rest }) => rest),
        },
        accommodation: (await rowsToAccommodationDTOs([accommodation]))[0],
      }
    }),

  getDocumentSignedUrl: bailleurProcedure('manage_applications')
    .input(
      z.object({
        type: z.enum(['tenantPdf', 'tenantUrl', 'document']),
        tenantId: z.string().uuid().optional(),
        documentId: z.string().uuid().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const REDIRECT_TTL = '60s'

      let targetId: string

      if (input.type === 'document') {
        if (!input.documentId) throw new TRPCError({ code: 'BAD_REQUEST', message: 'documentId is required' })

        const doc = await db.query.dossierFacileDocuments.findFirst({
          where: eq(dossierFacileDocuments.id, input.documentId),
          columns: { id: true, tenantId: true },
        })
        if (!doc) throw new TRPCError({ code: 'NOT_FOUND', message: 'Document not found' })

        // Verify access via tenant
        const tenant = await db.query.dossierFacileTenants.findFirst({
          where: eq(dossierFacileTenants.id, doc.tenantId),
          columns: { id: true },
        })
        if (!tenant) throw new TRPCError({ code: 'NOT_FOUND' })

        const application = await findScopedApplicationForTenant(ctx.session.user.id, tenant.id)
        if (!application) throw new TRPCError({ code: 'NOT_FOUND' })

        await verifyOwnerAccess(ctx.session.user.id, application.accommodationSlug)
        targetId = input.documentId
      } else {
        if (!input.tenantId) throw new TRPCError({ code: 'BAD_REQUEST', message: 'tenantId is required' })

        const application = await findScopedApplicationForTenant(ctx.session.user.id, input.tenantId)
        if (!application) throw new TRPCError({ code: 'NOT_FOUND' })

        await verifyOwnerAccess(ctx.session.user.id, application.accommodationSlug)
        targetId = input.tenantId
      }

      const token = await new SignJWT({ urlType: input.type, targetId })
        .setProtectedHeader({ alg: 'HS256' })
        .setSubject(ctx.session.user.id)
        .setExpirationTime(REDIRECT_TTL)
        .setIssuedAt()
        .sign(getJwtSecret())

      return { redirectUrl: `/api/df-redirect?token=${token}` }
    }),

  listOwnerResidences: bailleurProcedure('manage_applications')
    .input(z.object({ ownerId: z.number().optional() }))
    .query(async ({ ctx, input }) => {
      const owner = await getOwnerForUser(ctx.session.user.id, input.ownerId)
      if (!owner) return { items: [], truncated: false }

      const scope = await getAccommodationScope(ctx.session.user.id)
      const rows = await db
        .select({
          id: accommodations.id,
          name: accommodations.name,
          cityName: cities.name,
          acceptsApplications: accommodations.acceptsApplications,
        })
        .from(accommodations)
        .leftJoin(
          accommodationAddresses,
          and(eq(accommodationAddresses.accommodationId, accommodations.id), eq(accommodationAddresses.isMain, true)),
        )
        .leftJoin(cities, eq(accommodationAddresses.cityId, cities.id))
        .where(and(eq(accommodations.ownerId, owner.id), scopeAccommodationIdCondition(scope)))
        .orderBy(asc(accommodations.name))
        .limit(SCOPE_RESIDENCES_LIMIT + 1)

      return { items: rows.slice(0, SCOPE_RESIDENCES_LIMIT), truncated: rows.length > SCOPE_RESIDENCES_LIMIT }
    }),

  // ─── Espace Contacts ─────────────────────────────────────────────────────

  // Active/change le mode de réception des candidatures (self-service). Le mode s'applique à tout le
  // bailleur : seul un administrateur peut le changer, pas un gestionnaire, même restreint à une résidence.
  setContactMode: bailleurAdministratorProcedure
    .input(z.object({ mode: ZOwnerContactMode, ownerId: z.number().optional() }))
    .mutation(async ({ ctx, input }) => {
      if (input.mode === EOwnerContactMode.DOSSIER_FACILE && !isDossierFacileSelectable()) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: 'DossierFacile is not available yet' })
      }

      const owner = await getOwnerForUser(ctx.session.user.id, input.ownerId)
      if (!owner) throw new TRPCError({ code: 'NOT_FOUND', message: 'Owner not found' })

      const scope = await getAccommodationScope(ctx.session.user.id)
      if (!scopeHasAnyAccommodation(scope)) {
        throw new TRPCError({ code: 'FORBIDDEN', message: 'Aucune résidence dans votre périmètre' })
      }

      const previousMode = owner.contactMode

      await db.update(owners).set({ contactMode: input.mode, updatedBy: ctx.session.user.id }).where(eq(owners.id, owner.id))

      // Le choix du mode (DossierFacile / coordonnées / aucun) est tracé dans le journal : c'est
      // l'indicateur d'adoption suivi côté administration. On n'enregistre que les vrais changements.
      if (previousMode !== input.mode) {
        await logActivity({
          userId: ctx.session.user.id,
          userName: ctx.session.user.name,
          action: 'owner.contact_mode_updated',
          entityType: 'owner',
          entityId: String(owner.id),
          entityName: owner.name,
          ownerId: owner.id,
          ownerName: owner.name,
          metadata: { diff: { contactMode: { old: previousMode, new: input.mode } } },
        })

        // Confirmation envoyée aux administrateurs du bailleur. Seul le parcours « coordonnées » est
        // couvert : un passage vers/depuis DossierFacile n'est ni une activation ni une désactivation.
        if (previousMode === EOwnerContactMode.NONE && input.mode === EOwnerContactMode.CONTACTS) {
          await notifyContactModeActivated({ owner: { id: owner.id, name: owner.name } })
        } else if (previousMode === EOwnerContactMode.CONTACTS && input.mode === EOwnerContactMode.NONE) {
          await notifyContactModeDeactivated({ owner: { id: owner.id, name: owner.name } })
        }
      }

      return { contactMode: input.mode }
    }),

  // Écran « Paramètres de réception » : résidences ouvertes aux candidatures, gestionnaires affectés
  // à chacune (déduits de `manage_applications` et du périmètre) et liste d'attente.
  getContactReceptionSettings: bailleurAdministratorProcedure
    .input(z.object({ ownerId: z.number().optional() }))
    .query(async ({ ctx, input }) => {
      const owner = await getOwnerForUser(ctx.session.user.id, input.ownerId)
      if (!owner) throw new TRPCError({ code: 'FORBIDDEN', message: 'Bailleur introuvable' })

      const [residences, gestionnaires] = await Promise.all([
        db
          .select({
            id: accommodations.id,
            name: accommodations.name,
            cityName: cities.name,
            departmentCode: departments.code,
            acceptsApplications: accommodations.acceptsApplications,
            acceptWaitingList: accommodations.acceptWaitingList,
            rejectsOverMaxAge: accommodations.rejectsOverMaxAge,
          })
          .from(accommodations)
          .leftJoin(
            accommodationAddresses,
            and(eq(accommodationAddresses.accommodationId, accommodations.id), eq(accommodationAddresses.isMain, true)),
          )
          .leftJoin(cities, eq(accommodationAddresses.cityId, cities.id))
          .leftJoin(departments, eq(cities.departmentId, departments.id))
          .where(and(eq(accommodations.ownerId, owner.id), eq(accommodations.published, true)))
          .orderBy(asc(accommodations.name))
          .limit(SCOPE_RESIDENCES_LIMIT),
        readOwnerGestionnaires(owner.id),
      ])

      return {
        hasGestionnaires: gestionnaires.length > 0,
        residences: residences.map((r) => ({
          ...r,
          acceptWaitingList: r.acceptWaitingList ?? false,
          managers: gestionnaires.filter((g) => isAssignedToResidence(g, r.id)).map((g) => ({ id: g.id, name: moderationTargetName(g) })),
        })),
      }
    }),

  saveContactReceptionSettings: bailleurAdministratorProcedure.input(ZSaveContactReceptionSettings).mutation(async ({ ctx, input }) => {
    const owner = await getOwnerForUser(ctx.session.user.id, input.ownerId)
    if (!owner) throw new TRPCError({ code: 'FORBIDDEN', message: 'Bailleur introuvable' })

    assertPermissionsMatchContactMode(['manage_applications'], owner.contactMode)

    const checkedIds = input.residences.map((r) => r.accommodationId)
    if (new Set(checkedIds).size !== checkedIds.length) {
      throw new TRPCError({ code: 'BAD_REQUEST', message: 'Une résidence apparait plusieurs fois dans la selection' })
    }

    const ownerResidences = await db
      .select({ id: accommodations.id, name: accommodations.name, published: accommodations.published })
      .from(accommodations)
      .where(eq(accommodations.ownerId, owner.id))
    const ownedIds = new Set(ownerResidences.map((r) => r.id))
    if (checkedIds.some((id) => !ownedIds.has(id))) {
      throw new TRPCError({ code: 'BAD_REQUEST', message: "Une residence selectionnee n'appartient pas a ce bailleur" })
    }
    const unpublishedIds = new Set(ownerResidences.filter((r) => !r.published).map((r) => r.id))
    if (checkedIds.some((id) => unpublishedIds.has(id))) {
      throw new TRPCError({ code: 'BAD_REQUEST', message: 'Une résidence dépubliée ne peut pas recevoir de contacts' })
    }

    const gestionnaires = await readOwnerGestionnaires(owner.id)
    const gestionnaireIds = new Set(gestionnaires.map((g) => g.id))
    const unknownIds = [...new Set(input.residences.flatMap((r) => r.managerIds))].filter((id) => !gestionnaireIds.has(id))
    if (unknownIds.length > 0) {
      const otherMembers = await db
        .select({ id: user.id })
        .from(user)
        .where(and(inArray(user.id, unknownIds), eq(user.ownerId, owner.id), eq(user.role, 'owner')))
      if (otherMembers.length > 0) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: "Seuls les gestionnaires disposent d'autorisations a accorder" })
      }
      throw new TRPCError({ code: 'NOT_FOUND', message: 'Utilisateur non trouve' })
    }

    if (gestionnaires.length > 0) {
      const withoutManager = input.residences.find((r) => r.managerIds.length === 0)
      if (withoutManager) {
        const name = ownerResidences.find((r) => r.id === withoutManager.accommodationId)?.name
        throw new TRPCError({ code: 'BAD_REQUEST', message: `${name} : sélectionnez au moins un gestionnaire` })
      }
    }

    const changes: Array<{
      gestionnaire: OwnerGestionnaire
      permissions: BailleurPermission[]
      scope: TBailleurAccommodationScope | null
    }> = []
    for (const gestionnaire of gestionnaires) {
      const selectedIn = input.residences.filter((r) => r.managerIds.includes(gestionnaire.id)).map((r) => r.accommodationId)
      const next = nextManagerAssignment({
        scope: gestionnaire.scope,
        selectedIn,
        removedFrom: checkedIds.filter((id) => !selectedIn.includes(id)),
      })
      const permissions = sanitizeGestionnairePermissions(
        nextApplicationsPermissions(gestionnaire.bailleurPermissions, next.applicationsEnabled),
        owner.contactMode,
      )
      if (permissionsKey(permissions) === permissionsKey(gestionnaire.bailleurPermissions) && !next.scope) continue

      if (!hasUsableGestionnairePermissions(permissions)) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message: `${moderationTargetName(gestionnaire)} : Gestion des candidats est sa seule autorisation. Modifiez son compte depuis Gestion des utilisateurs.`,
        })
      }
      changes.push({ gestionnaire, permissions, scope: next.scope })
    }

    const previousResidences = await readEligibleResidences(owner.id, ALL_ACCOMMODATIONS)
    const previousScopes = new Map(
      await Promise.all(
        changes.filter((c) => c.scope).map(async (c) => [c.gestionnaire.id, await readApplicationScope(c.gestionnaire.id)] as const),
      ),
    )
    const managedBefore = new Map(
      await Promise.all(changes.map(async (c) => [c.gestionnaire.id, await readManagedResidences(c.gestionnaire.id)] as const)),
    )

    await db.transaction(async (tx) => {
      await writeEligibleResidences(tx, owner.id, ALL_ACCOMMODATIONS, { mode: 'restricted', accommodationIds: checkedIds })
      for (const acceptWaitingList of [true, false]) {
        const ids = input.residences.filter((r) => r.acceptWaitingList === acceptWaitingList).map((r) => r.accommodationId)
        if (ids.length === 0) continue
        await tx
          .update(accommodations)
          .set({ acceptWaitingList })
          .where(and(eq(accommodations.ownerId, owner.id), inArray(accommodations.id, ids)))
      }
      for (const rejectsOverMaxAge of [true, false]) {
        const ids = input.residences.filter((r) => r.rejectsOverMaxAge === rejectsOverMaxAge).map((r) => r.accommodationId)
        if (ids.length === 0) continue
        await tx
          .update(accommodations)
          .set({ rejectsOverMaxAge })
          .where(and(eq(accommodations.ownerId, owner.id), inArray(accommodations.id, ids)))
      }
      for (const change of changes) {
        await tx
          .update(user)
          .set({ bailleurPermissions: change.permissions, updatedAt: new Date() })
          .where(eq(user.id, change.gestionnaire.id))
        if (change.scope) {
          await writeApplicationScope(tx, {
            userId: change.gestionnaire.id,
            ownerId: owner.id,
            bailleurRole: 'gestionnaire',
            scope: change.scope,
          })
        }
      }
    })

    const log = (entry: Pick<Parameters<typeof logActivity>[0], 'action' | 'entityType' | 'entityId' | 'entityName' | 'metadata'>) =>
      logActivity({
        userId: ctx.session.user.id,
        userName: ctx.session.user.name,
        ownerId: owner.id,
        ownerName: owner.name,
        ...entry,
      })
    const ownerEntity = { entityType: 'owner', entityId: String(owner.id), entityName: owner.name } as const

    const eligibleAfter = await readEligibleResidences(owner.id, ALL_ACCOMMODATIONS)
    const residencesBefore = describeEligibleResidences(previousResidences)
    const residencesAfter = describeEligibleResidences(eligibleAfter)
    if (residencesBefore !== residencesAfter) {
      await log({
        ...ownerEntity,
        action: 'owner.application_residences_updated',
        metadata: { diff: { applicationResidences: { old: residencesBefore, new: residencesAfter } } },
      })
      // Les administrateurs sont informés du delta (résidences fermées/ouvertes aux demandes).
      await notifyContactResidencesUpdated({
        owner: { id: owner.id, name: owner.name },
        before: previousResidences,
        after: eligibleAfter,
      })
    }

    const nextPermissions = new Map(changes.map((c) => [c.gestionnaire.id, c.permissions]))
    const managersBefore = moderationManagerNames(gestionnaires, (g) => g.bailleurPermissions)
    const managersAfter = moderationManagerNames(gestionnaires, (g) => nextPermissions.get(g.id) ?? g.bailleurPermissions)
    if (managersBefore !== managersAfter) {
      await log({
        ...ownerEntity,
        action: 'owner.moderation_managers_updated',
        metadata: { diff: { moderationManagers: { old: managersBefore, new: managersAfter } } },
      })
    }

    for (const [userId, previousScope] of previousScopes) {
      const before = describeApplicationScope(previousScope)
      const after = describeApplicationScope(await readApplicationScope(userId))
      const gestionnaire = gestionnaires.find((g) => g.id === userId)
      if (before === after || !gestionnaire) continue
      await log({
        action: 'owner.user_application_scope_updated',
        entityType: 'user',
        entityId: userId,
        entityName: moderationTargetName(gestionnaire),
        metadata: { diff: { applicationScope: { old: before, new: after } } },
      })
    }

    for (const change of changes) {
      await notifyApplicationsManagementGranted({
        userId: change.gestionnaire.id,
        before: managedBefore.get(change.gestionnaire.id) ?? null,
        owner,
      })
    }

    return { updated: changes.length }
  }),

  contactStats: bailleurProcedure('manage_applications')
    .input(z.object({ period: ZStatisticsPeriod, ownerId: z.number().optional() }))
    .query(async ({ ctx, input }) => {
      const stats = await getContactStatsForUser({ userId: ctx.session.user.id, ownerId: input.ownerId, period: input.period })
      return { rows: stats?.rows ?? [], total: stats?.total ?? emptyContactStats() }
    }),

  // Grille de résidences avec le nombre de contacts « à rappeler » (statut a_contacter).
  listResidencesWithContactCounts: bailleurProcedure('manage_applications')
    .input(z.object({ search: z.string().optional(), ownerId: z.number().optional() }))
    .query(async ({ ctx, input }) => {
      const owner = await getOwnerForUser(ctx.session.user.id, input.ownerId)
      if (!owner) return { mode: EOwnerContactMode.NONE, residences: [] }

      const scope = await getAccommodationScope(ctx.session.user.id)
      // Une résidence fermée aux candidatures reste présentée tant qu'elle porte des demandes encore visibles.
      const conditions = [
        eq(accommodations.ownerId, owner.id),
        or(inReceptionList(), hasVisibleRequestSql(owner.contactMode)),
        scopeAccommodationIdCondition(scope),
      ].filter(Boolean) as SQL[]
      if (input.search && input.search.length >= 2) {
        const pattern = `%${input.search}%`
        conditions.push(
          sql`(immutable_unaccent(${accommodations.name}) ILIKE immutable_unaccent(${pattern}) OR immutable_unaccent(${cities.name}) ILIKE immutable_unaccent(${pattern}))`,
        )
      }

      const residencesRows = await db
        .select({
          id: accommodations.id,
          slug: accommodations.slug,
          name: accommodations.name,
          cityName: cities.name,
          departmentCode: departments.code,
          disponibilites: DISPONIBILITES_SQL,
          published: accommodations.published,
          acceptsApplications: accommodations.acceptsApplications,
          applicationsSuspendedAt: accommodations.applicationsSuspendedAt,
          applicationsSuspensionReason: accommodations.applicationsSuspensionReason,
        })
        .from(accommodations)
        .leftJoin(
          accommodationAddresses,
          and(eq(accommodationAddresses.accommodationId, accommodations.id), eq(accommodationAddresses.isMain, true)),
        )
        .leftJoin(cities, eq(accommodationAddresses.cityId, cities.id))
        .leftJoin(departments, eq(cities.departmentId, departments.id))
        .where(and(...conditions))
        .orderBy(asc(accommodations.name))

      const slugs = residencesRows.map((r) => r.slug)
      const countMap = new Map<string, number>()

      if (slugs.length > 0 && owner.contactMode === EOwnerContactMode.DOSSIER_FACILE) {
        const counts = await db
          .select({ slug: dossierFacileApplications.accommodationSlug, n: sql<number>`count(*)::int` })
          .from(dossierFacileApplications)
          .innerJoin(dossierFacileTenants, eq(dossierFacileApplications.tenantId, dossierFacileTenants.id))
          .where(
            and(
              inArray(dossierFacileApplications.accommodationSlug, slugs),
              eq(dossierFacileApplications.status, A_RAPPELER_STATUS),
              visibleDossierFacileApplication(),
            ),
          )
          .groupBy(dossierFacileApplications.accommodationSlug)
        for (const c of counts) countMap.set(c.slug, c.n)
      } else if (slugs.length > 0 && owner.contactMode === EOwnerContactMode.CONTACTS) {
        const counts = await db
          .select({ slug: accommodations.slug, n: sql<number>`count(*)::int` })
          .from(contactRequests)
          .innerJoin(accommodations, eq(contactRequests.accommodationId, accommodations.id))
          .where(
            and(
              inArray(
                contactRequests.accommodationId,
                residencesRows.map((r) => r.id),
              ),
              eq(contactRequests.status, A_RAPPELER_STATUS),
              visibleContactRequest(),
            ),
          )
          .groupBy(accommodations.slug)
        for (const c of counts) countMap.set(c.slug, c.n)
      }

      return {
        mode: owner.contactMode,
        residences: residencesRows.map(({ published, acceptsApplications, applicationsSuspendedAt, ...r }) => ({
          ...r,
          reception: receptionState({ published, acceptsApplications, applicationsSuspendedAt }),
          aRappelerCount: countMap.get(r.slug) ?? 0,
        })),
      }
    }),

  // Détail d'une résidence + ses contacts (source selon le mode du gestionnaire).
  listContactsByResidence: bailleurProcedure('manage_applications')
    .input(z.object({ slug: z.string() }))
    .query(async ({ ctx, input }) => {
      await verifyOwnerAccess(ctx.session.user.id, input.slug)

      const [residence] = await db
        .select({
          id: accommodations.id,
          name: accommodations.name,
          cityName: cities.name,
          departmentCode: departments.code,
          disponibilites: DISPONIBILITES_SQL,
          mode: owners.contactMode,
          published: accommodations.published,
          acceptsApplications: accommodations.acceptsApplications,
          applicationsSuspendedAt: accommodations.applicationsSuspendedAt,
          applicationsSuspensionReason: accommodations.applicationsSuspensionReason,
        })
        .from(accommodations)
        .leftJoin(
          accommodationAddresses,
          and(eq(accommodationAddresses.accommodationId, accommodations.id), eq(accommodationAddresses.isMain, true)),
        )
        .leftJoin(cities, eq(accommodationAddresses.cityId, cities.id))
        .leftJoin(departments, eq(cities.departmentId, departments.id))
        .leftJoin(owners, eq(accommodations.ownerId, owners.id))
        .where(eq(accommodations.slug, input.slug))
        .limit(1)

      if (!residence) throw new TRPCError({ code: 'NOT_FOUND', message: 'Accommodation not found' })

      const mode = residence.mode ?? EOwnerContactMode.NONE

      let items: Array<{
        id: string
        studentName: string | null
        studentBirthdate: string | null
        scholarshipStatus: string | null
        isWorkStudy: boolean | null
        studyYear: EStudyYear | null
        apartmentType: string | null
        status: string
        createdAt: Date
        source: EContactSource
      }> = []

      if (mode === EOwnerContactMode.DOSSIER_FACILE) {
        const rows = await db
          .select({
            id: dossierFacileApplications.id,
            studentName: DOSSIER_FACILE_STUDENT_NAME_SQL,
            studentBirthdate: user.birthdate,
            scholarshipStatus: user.scholarshipStatus,
            isWorkStudy: user.isWorkStudy,
            studyYear: user.studyYear,
            apartmentType: dossierFacileApplications.apartmentType,
            status: dossierFacileApplications.status,
            createdAt: dossierFacileApplications.createdAt,
            source: sql<EContactSource.DOSSIER_FACILE>`'dossier_facile'`,
          })
          .from(dossierFacileApplications)
          .innerJoin(dossierFacileTenants, eq(dossierFacileApplications.tenantId, dossierFacileTenants.id))
          .leftJoin(user, eq(dossierFacileTenants.userId, user.id))
          .where(and(eq(dossierFacileApplications.accommodationSlug, input.slug), visibleDossierFacileApplication()))
          .orderBy(desc(dossierFacileApplications.createdAt))
        items = rows.map((row) => ({ ...row, studyYear: parseStudyYear(row.studyYear) }))
      } else if (mode === EOwnerContactMode.CONTACTS) {
        const rows = await db
          .select({
            id: contactRequests.id,
            studentName: CONTACT_STUDENT_NAME_SQL,
            studentBirthdate: CONTACT_BIRTHDATE_SQL,
            scholarshipStatus: CONTACT_SCHOLARSHIP_STATUS_SQL,
            isWorkStudy: CONTACT_WORK_STUDY_SQL,
            studyYear: CONTACT_STUDY_YEAR_SQL,
            apartmentType: contactRequests.apartmentType,
            status: contactRequests.status,
            createdAt: contactRequests.createdAt,
            source: sql<EContactSource.CONTACT>`'contact'`,
          })
          .from(contactRequests)
          .leftJoin(user, eq(contactRequests.userId, user.id))
          .where(and(eq(contactRequests.accommodationId, residence.id), visibleContactRequest()))
          .orderBy(desc(contactRequests.createdAt))
        items = rows.map((row) => ({ ...row, studyYear: parseStudyYear(row.studyYear) }))
      }

      return {
        residence: {
          name: residence.name,
          cityName: residence.cityName,
          departmentCode: residence.departmentCode,
          disponibilites: residence.disponibilites,
          applicationsSuspensionReason: residence.applicationsSuspensionReason,
          reception: receptionState(residence),
          canManageReception: isBailleurAdministrator({
            role: ctx.session.user.role,
            bailleurRole: ctx.session.user.bailleurRole ?? null,
            bailleurPermissions: ctx.session.user.bailleurPermissions ?? [],
          }),
        },
        mode,
        items,
      }
    }),

  // Détail des coordonnées d'un contact (mode contacts).
  getContact: bailleurProcedure('manage_applications')
    .input(z.object({ id: z.string().uuid() }))
    .query(async ({ ctx, input }) => {
      const request = await findVisibleContactRequest(input.id)
      if (!request) throw new TRPCError({ code: 'NOT_FOUND', message: 'Contact not found' })

      await verifyOwnerAccessById(ctx.session.user.id, request.accommodationId)

      return {
        id: request.id,
        status: request.status,
        apartmentType: request.apartmentType,
        createdAt: request.createdAt,
        reviewedAt: request.reviewedAt,
        accommodationId: request.accommodationId,
        accommodationName: request.accommodation.name,
        studentName: contactStudentName(request),
        studentEmail: request.email ?? request.user?.email ?? null,
        studentPhone: request.phone ?? request.user?.phone ?? null,
        studentBirthdate: request.birthdate ?? request.user?.birthdate ?? null,
        scholarshipStatus: request.scholarshipStatus ?? request.user?.scholarshipStatus ?? null,
        isWorkStudy: request.isWorkStudy ?? request.user?.isWorkStudy ?? null,
        studyInstitution: request.studyInstitution ?? request.user?.studyInstitution ?? null,
        studyYear: parseStudyYear(request.studyYear ?? request.user?.studyYear),
      }
    }),

  setApplicationsSuspended: bailleurProcedure('manage_applications')
    .input(z.object({ slug: z.string(), suspended: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      await verifyOwnerAccess(ctx.session.user.id, input.slug)

      const [residence] = await db
        .select({
          id: accommodations.id,
          name: accommodations.name,
          slug: accommodations.slug,
          published: accommodations.published,
          acceptsApplications: accommodations.acceptsApplications,
          applicationsSuspendedAt: accommodations.applicationsSuspendedAt,
          ownerId: owners.id,
          ownerName: owners.name,
        })
        .from(accommodations)
        .innerJoin(owners, eq(accommodations.ownerId, owners.id))
        .where(eq(accommodations.slug, input.slug))
        .limit(1)
      if (!residence) throw new TRPCError({ code: 'NOT_FOUND', message: 'Accommodation not found' })

      if (!residence.published || !residence.acceptsApplications) {
        throw new TRPCError({ code: 'BAD_REQUEST', message: "Cette résidence n'est pas ouverte aux candidatures" })
      }

      if ((residence.applicationsSuspendedAt !== null) === input.suspended) {
        return { suspended: input.suspended }
      }

      const suspendedAt = input.suspended ? new Date() : null
      await db
        .update(accommodations)
        .set({
          applicationsSuspendedAt: suspendedAt,
          applicationsSuspendedById: input.suspended ? ctx.session.user.id : null,
          applicationsSuspensionReason: input.suspended ? 'manual' : null,
          // Reprise manuelle : le cycle alerte → suspension repart de zéro.
          ...(input.suspended ? {} : { unprocessedApplicationsWarnedAt: null, staleAvailabilityWarnedAt: null }),
          updatedAt: new Date(),
        })
        .where(eq(accommodations.id, residence.id))

      const owner = { id: residence.ownerId, name: residence.ownerName }
      await logActivity({
        userId: ctx.session.user.id,
        userName: ctx.session.user.name,
        action: input.suspended ? 'accommodation.applications_suspended' : 'accommodation.applications_resumed',
        entityType: 'accommodation',
        entityId: String(residence.id),
        entityName: residence.name,
        ownerId: owner.id,
        ownerName: owner.name,
        metadata: { slug: residence.slug },
      })

      if (suspendedAt) {
        await notifyApplicationsSuspended({
          accommodation: residence,
          actor: { id: ctx.session.user.id, name: ctx.session.user.name },
          owner,
          suspendedAt,
        })
      }

      return { suspended: input.suspended }
    }),

  // Changement de statut (drag & drop du board) — DossierFacile ou contact.
  updateContactStatus: bailleurProcedure('manage_applications')
    .input(z.object({ id: z.string().uuid(), status: ZContactStatus, source: ZContactSource }))
    .mutation(async ({ ctx, input }) => {
      const now = new Date()
      if (input.source === EContactSource.DOSSIER_FACILE) {
        // Même porte que la lecture : une candidature hors rétention ou au dossier non validé n'est
        // pas plus mutable qu'elle n'est consultable.
        const application = await findVisibleApplication(input.id)
        if (!application) throw new TRPCError({ code: 'NOT_FOUND', message: 'Candidature not found' })

        await verifyOwnerAccess(ctx.session.user.id, application.accommodationSlug)

        const [updated] = await db
          .update(dossierFacileApplications)
          .set({
            status: input.status,
            reviewedAt: now,
            updatedAt: now,
            ...contactedAtPatch(input.status, dossierFacileApplications.contactedAt, now),
          })
          .where(eq(dossierFacileApplications.id, input.id))
          .returning({ id: dossierFacileApplications.id, status: dossierFacileApplications.status })
        const [residence] = await db
          .select({ id: accommodations.id })
          .from(accommodations)
          .where(eq(accommodations.slug, application.accommodationSlug))
        if (residence) await resumeIfResolved(residence.id)
        await logContactModeration(
          ctx.session.user,
          eq(accommodations.slug, application.accommodationSlug),
          { type: 'dossier_facile_application', id: input.id },
          { old: application.status, new: input.status },
        )
        return updated
      }

      const request = await findVisibleContactRequest(input.id)
      if (!request) throw new TRPCError({ code: 'NOT_FOUND', message: 'Contact not found' })

      await verifyOwnerAccessById(ctx.session.user.id, request.accommodationId)

      const [updated] = await db
        .update(contactRequests)
        .set({ status: input.status, reviewedAt: now, updatedAt: now, ...contactedAtPatch(input.status, contactRequests.contactedAt, now) })
        .where(eq(contactRequests.id, input.id))
        .returning({ id: contactRequests.id, status: contactRequests.status })
      await resumeIfResolved(request.accommodationId)
      await logContactModeration(
        ctx.session.user,
        eq(accommodations.id, request.accommodationId),
        { type: 'contact_request', id: input.id },
        { old: request.status, new: input.status },
      )

      // L'étudiant est prévenu du refus — uniquement au passage vers « non retenu » (pas si la
      // fiche y était déjà), et si ses coordonnées sont encore présentes (non anonymisées).
      if (
        input.status === EContactStatus.NON_RETENU &&
        request.status !== EContactStatus.NON_RETENU &&
        request.email &&
        !request.anonymizedAt
      ) {
        await notifyContactRequestNotRetained({ email: request.email, accommodationId: request.accommodationId })
      }

      return updated
    }),

  users: createTRPCRouter({
    list: bailleurAdministratorProcedure
      .input(z.object({ ownerId: z.number().optional(), search: z.string().optional(), bailleurRole: z.enum(BAILLEUR_ROLES).optional() }))
      .query(async ({ ctx, input }) => {
        const owner = await getOwnerForUser(ctx.session.user.id, input.ownerId)
        if (!owner) throw new TRPCError({ code: 'FORBIDDEN', message: 'Bailleur introuvable' })

        const conditions = [eq(user.ownerId, owner.id), eq(user.role, 'owner')]
        if (input.bailleurRole) conditions.push(eq(user.bailleurRole, input.bailleurRole))
        if (input.search && input.search.length >= 2) {
          const searchCondition = or(
            ilike(user.email, `%${input.search}%`),
            ilike(user.firstname, `%${input.search}%`),
            ilike(user.lastname, `%${input.search}%`),
          )
          if (searchCondition) conditions.push(searchCondition)
        }

        const items = await db
          .select({
            id: user.id,
            email: user.email,
            firstname: user.firstname,
            lastname: user.lastname,
            bailleurRole: user.bailleurRole,
            bailleurPermissions: user.bailleurPermissions,
            applicationScopeRestricted: user.applicationScopeRestricted,
            createdAt: user.createdAt,
          })
          .from(user)
          .where(and(...conditions))
          .orderBy(user.firstname, user.lastname)

        const restrictedIds = items.filter((i) => i.applicationScopeRestricted).map((i) => i.id)
        const counts = new Map<string, number>()
        if (restrictedIds.length > 0) {
          const rows = await db
            .select({ userId: bailleurAccommodationScopes.userId, n: sql<number>`count(*)::int` })
            .from(bailleurAccommodationScopes)
            .innerJoin(accommodations, eq(accommodations.id, bailleurAccommodationScopes.accommodationId))
            // Même filtre que la page Contacts : une résidence fermée aux candidatures n'y apparaît pas.
            .where(and(inArray(bailleurAccommodationScopes.userId, restrictedIds), eq(accommodations.ownerId, owner.id), inReceptionList()))
            .groupBy(bailleurAccommodationScopes.userId)
          for (const r of rows) counts.set(r.userId, r.n)
        }

        return {
          items: items.map(({ applicationScopeRestricted, ...rest }) => ({
            ...rest,
            applicationScopeCount: applicationScopeRestricted ? (counts.get(rest.id) ?? 0) : null,
          })),
          ownerId: owner.id,
        }
      }),

    // Reserve aux administrateurs, comme le reste de `users.*` : le seul consommateur est le
    // formulaire d'edition, lui-meme accessible aux seuls administrateurs.
    getById: bailleurAdministratorProcedure
      .input(z.object({ id: z.string(), ownerId: z.number().optional() }))
      .query(async ({ ctx, input }) => {
        const owner = await getOwnerForUser(ctx.session.user.id, input.ownerId)
        if (!owner) throw new TRPCError({ code: 'FORBIDDEN' })

        const target = await db.query.user.findFirst({
          where: and(eq(user.id, input.id), eq(user.ownerId, owner.id), eq(user.role, 'owner')),
        })
        if (!target) throw new TRPCError({ code: 'NOT_FOUND', message: 'Utilisateur non trouve' })

        return {
          id: target.id,
          email: target.email,
          firstname: target.firstname,
          lastname: target.lastname,
          bailleurRole: target.bailleurRole,
          bailleurPermissions: target.bailleurPermissions,
          applicationScope: await readApplicationScope(target.id),
        }
      }),

    create: bailleurAdministratorProcedure
      .input(
        zCreateBailleurUser
          .extend({ ownerId: z.number().optional() })
          .refine(gestionnairePermissionsAreUsable, GESTIONNAIRE_PERMISSIONS_REQUIRED),
      )
      .mutation(async ({ ctx, input }) => {
        const owner = await getOwnerForUser(ctx.session.user.id, input.ownerId)
        if (!owner) throw new TRPCError({ code: 'FORBIDDEN', message: 'Bailleur introuvable' })

        assertPermissionsMatchContactMode(input.bailleurPermissions, owner.contactMode)

        const existing = await db.query.user.findFirst({ where: eq(user.email, input.email) })
        if (existing) {
          throw new TRPCError({ code: 'CONFLICT', message: 'Un utilisateur existe deja avec cet email' })
        }

        const id = crypto.randomUUID()
        const createdPermissions =
          input.bailleurRole === 'administrator' ? [] : sanitizeGestionnairePermissions(input.bailleurPermissions, owner.contactMode)
        const scopeOpensResidences = createdPermissions.includes('manage_applications') && input.applicationScope !== undefined
        const eligibleBefore = scopeOpensResidences ? await readEligibleResidences(owner.id, ALL_ACCOMMODATIONS) : []
        let openedCount = 0
        const created = await db.transaction(async (tx) => {
          if (input.bailleurRole === 'administrator') {
            await assertAdministratorSlotAvailable(tx, owner.id)
          }
          const [row] = await tx
            .insert(user)
            .values({
              id,
              email: input.email,
              name: `${input.firstname} ${input.lastname}`,
              firstname: input.firstname,
              lastname: input.lastname,
              role: 'owner',
              ownerId: owner.id,
              bailleurRole: input.bailleurRole,
              bailleurPermissions: createdPermissions,
            })
            .returning()

          if (input.applicationScope) {
            await writeApplicationScope(tx, {
              userId: id,
              ownerId: owner.id,
              bailleurRole: input.bailleurRole,
              scope: input.applicationScope,
            })
            if (scopeOpensResidences) {
              openedCount = await openScopeResidences(tx, owner.id, input.applicationScope, input.openClosedResidences === true)
            }
          }

          return row
        })
        if (openedCount > 0) await reportOpenedResidences(ctx.session.user, owner, eligibleBefore)

        try {
          await sendOwnerWelcomeEmail(created.email, {
            firstname: input.firstname,
            lastname: input.lastname,
            isAdministrator: created.bailleurRole === 'administrator',
          })
        } catch (err) {
          console.error('Erreur envoi email bienvenue gestionnaire', err)
        }
        await notifyApplicationsManagementGranted({ userId: created.id, before: null, owner })

        return created
      }),

    update: bailleurAdministratorProcedure
      .input(
        zUpdateBailleurUser
          .extend({ ownerId: z.number().optional() })
          .refine(gestionnairePermissionsAreUsable, GESTIONNAIRE_PERMISSIONS_REQUIRED),
      )
      .mutation(async ({ ctx, input }) => {
        const owner = await getOwnerForUser(ctx.session.user.id, input.ownerId)
        if (!owner) throw new TRPCError({ code: 'FORBIDDEN', message: 'Bailleur introuvable' })

        const target = await db.query.user.findFirst({
          where: and(eq(user.id, input.id), eq(user.ownerId, owner.id), eq(user.role, 'owner')),
        })
        if (!target) throw new TRPCError({ code: 'NOT_FOUND', message: 'Utilisateur non trouve' })

        const caller = {
          role: ctx.session.user.role,
          bailleurRole: ctx.session.user.bailleurRole ?? null,
          bailleurPermissions: ctx.session.user.bailleurPermissions ?? [],
        }

        // Garde defensive : l'ecran des utilisateurs n'est deja atteignable que par un administrateur.
        if (target.id === ctx.session.user.id && !canEditOwnAccount(caller)) {
          throw new TRPCError({
            code: 'FORBIDDEN',
            message: 'Vous ne pouvez pas modifier votre propre compte : contactez un administrateur de votre bailleur',
          })
        }

        if (input.bailleurPermissions !== undefined) {
          assertPermissionsMatchContactMode(input.bailleurPermissions, owner.contactMode)
        }

        const updateData: Record<string, unknown> = { updatedAt: new Date() }
        if (input.email !== undefined && input.email !== target.email) {
          const existing = await db.query.user.findFirst({
            where: and(eq(user.email, input.email), ne(user.id, target.id)),
          })
          if (existing) {
            throw new TRPCError({ code: 'CONFLICT', message: 'Un utilisateur existe deja avec cet email' })
          }
          updateData.email = input.email
        }
        if (input.firstname !== undefined) updateData.firstname = input.firstname
        if (input.lastname !== undefined) updateData.lastname = input.lastname
        if (input.firstname !== undefined || input.lastname !== undefined) {
          updateData.name = `${input.firstname ?? target.firstname} ${input.lastname ?? target.lastname}`
        }
        if (input.bailleurRole !== undefined) {
          updateData.bailleurRole = input.bailleurRole
          if (input.bailleurRole === 'administrator') {
            updateData.bailleurPermissions = []
          }
        }
        if (input.bailleurPermissions !== undefined && input.bailleurRole !== 'administrator') {
          updateData.bailleurPermissions = sanitizeGestionnairePermissions(input.bailleurPermissions, owner.contactMode)
        }

        if (target.id === ctx.session.user.id && updateData.bailleurRole && updateData.bailleurRole !== 'administrator') {
          throw new TRPCError({ code: 'BAD_REQUEST', message: 'Vous ne pouvez pas retirer votre propre role administrateur' })
        }

        const promotes = input.bailleurRole === 'administrator' && target.bailleurRole !== 'administrator'
        const demotes =
          input.bailleurRole !== undefined && input.bailleurRole !== 'administrator' && target.bailleurRole === 'administrator'

        const nextRole = (input.bailleurRole ?? target.bailleurRole ?? 'gestionnaire') as BailleurRole
        if (nextRole === 'administrator' && input.applicationScope?.mode === 'restricted') {
          throw new TRPCError({ code: 'BAD_REQUEST', message: 'Un administrateur accède à toutes les résidences' })
        }
        // Une promotion en administrateur efface le périmètre, comme elle vide déjà les autorisations.
        const scopeToWrite: TBailleurAccommodationScope | undefined =
          nextRole === 'administrator' ? { mode: 'all' } : input.applicationScope

        const previousScope = scopeToWrite ? await readApplicationScope(target.id) : null
        const managedBefore = await readManagedResidences(target.id)
        const nextPermissions = (updateData.bailleurPermissions as BailleurPermission[] | undefined) ?? target.bailleurPermissions
        const scopeOpensResidences = nextRole === 'gestionnaire' && nextPermissions.includes('manage_applications') && !!scopeToWrite
        const eligibleBefore = scopeOpensResidences ? await readEligibleResidences(owner.id, ALL_ACCOMMODATIONS) : []
        let openedCount = 0

        const updated = await db.transaction(async (tx) => {
          // Promotion seulement : editer le nom d'un administrateur en place ne doit pas buter sur le plafond.
          if (promotes) await assertAdministratorSlotAvailable(tx, owner.id, target.id)
          // Pendant de la garde de `delete` : une retrogradation ne doit pas laisser le bailleur sans administrateur.
          if (demotes) await assertNotLastAdministrator(tx, owner.id, target.id, LAST_ADMINISTRATOR_MESSAGE)
          const [row] = await tx.update(user).set(updateData).where(eq(user.id, input.id)).returning()
          if (scopeToWrite) {
            await writeApplicationScope(tx, { userId: target.id, ownerId: owner.id, bailleurRole: nextRole, scope: scopeToWrite })
            if (scopeOpensResidences) {
              openedCount = await openScopeResidences(tx, owner.id, scopeToWrite, input.openClosedResidences === true)
            }
          }
          return row
        })
        if (openedCount > 0) await reportOpenedResidences(ctx.session.user, owner, eligibleBefore)

        if (previousScope) {
          const nextScope = await readApplicationScope(target.id)
          const before = describeApplicationScope(previousScope)
          const after = describeApplicationScope(nextScope)
          // Hors transaction : `logActivity` écrit via l'instance `db` globale, pas via `tx`.
          if (before !== after) {
            await logActivity({
              userId: ctx.session.user.id,
              userName: ctx.session.user.name,
              action: 'owner.user_application_scope_updated',
              entityType: 'user',
              entityId: target.id,
              entityName: moderationTargetName(target),
              ownerId: owner.id,
              ownerName: owner.name,
              metadata: { diff: { applicationScope: { old: before, new: after } } },
            })
          }
        }

        await notifyApplicationsManagementGranted({ userId: target.id, before: managedBefore, owner })

        if (promotes || demotes) {
          try {
            await syncBrevoOwnerAdministrator(updated.email, updated.bailleurRole === 'administrator')
          } catch (err) {
            console.error('Erreur synchronisation Brevo du statut administrateur', err)
          }
        }

        return updated
      }),

    delete: bailleurAdministratorProcedure
      .input(z.object({ id: z.string(), ownerId: z.number().optional() }))
      .mutation(async ({ ctx, input }) => {
        if (input.id === ctx.session.user.id) {
          throw new TRPCError({ code: 'BAD_REQUEST', message: 'Vous ne pouvez pas vous supprimer vous-meme' })
        }

        const owner = await getOwnerForUser(ctx.session.user.id, input.ownerId)
        if (!owner) throw new TRPCError({ code: 'FORBIDDEN', message: 'Bailleur introuvable' })

        const target = await db.query.user.findFirst({
          where: and(eq(user.id, input.id), eq(user.ownerId, owner.id), eq(user.role, 'owner')),
        })
        if (!target) throw new TRPCError({ code: 'NOT_FOUND', message: 'Utilisateur non trouve' })

        await db.transaction(async (tx) => {
          if (target.bailleurRole === 'administrator') {
            await assertNotLastAdministrator(tx, owner.id, target.id, 'Impossible de supprimer le dernier administrateur du bailleur')
          }
          await tx.delete(user).where(eq(user.id, input.id))
        })
        return { id: input.id }
      }),
  }),
})
