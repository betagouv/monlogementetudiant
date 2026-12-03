import { and, asc, eq, inArray, isNotNull, isNull, lte, or, sql } from 'drizzle-orm'
import { db } from '~/server/db'
import { accommodationAddresses } from '~/server/db/schema/accommodation-addresses'
import { accommodationTypologies } from '~/server/db/schema/accommodation-typologies'
import { accommodations } from '~/server/db/schema/accommodations'
import { cities } from '~/server/db/schema/cities'
import { recomputeAndPersistAggregates } from '~/server/lib/typologies'
import { logActivity } from '~/server/services/activity-logger'
import { type AccommodationScope, scopeAccommodationIdCondition } from './accommodation-scope'
import { resumeIfResolved } from './inactivity-suspension'

export const withAvailabilityCondition = sql`exists (select 1 from ${accommodationTypologies} where ${accommodationTypologies.accommodationId} = ${accommodations.id} and ${accommodationTypologies.nbAvailable} is not null)`

const withTypologyCondition = sql`exists (select 1 from ${accommodationTypologies} where ${accommodationTypologies.accommodationId} = ${accommodations.id})`

/** Adresse principale, unique par résidence : la jointure ne duplique pas les lignes. */
export const mainAddressJoin = and(eq(accommodationAddresses.accommodationId, accommodations.id), eq(accommodationAddresses.isMain, true))

/** Typologies des résidences (renseignées seulement, sauf `includeUnset`), avec le total disponible et la dernière mise à jour par résidence. */
export async function loadAvailabilitySummaries(accommodationIds: number[], { includeUnset = false } = {}) {
  if (accommodationIds.length === 0) return new Map<number, AvailabilitySummary>()
  const rows = await db
    .select({
      accommodationId: accommodationTypologies.accommodationId,
      type: accommodationTypologies.type,
      nbAvailable: accommodationTypologies.nbAvailable,
      nbTotal: accommodationTypologies.nbTotal,
      availabilityUpdatedAt: accommodationTypologies.availabilityUpdatedAt,
    })
    .from(accommodationTypologies)
    .where(
      and(
        inArray(accommodationTypologies.accommodationId, accommodationIds),
        includeUnset ? undefined : isNotNull(accommodationTypologies.nbAvailable),
      ),
    )
    .orderBy(asc(accommodationTypologies.type))

  const summaries = new Map<number, AvailabilitySummary>()
  for (const { accommodationId, availabilityUpdatedAt, ...typology } of rows) {
    const summary = summaries.get(accommodationId) ?? { nbAvailable: 0, lastUpdatedAt: null, typologies: [] }
    summary.nbAvailable += typology.nbAvailable ?? 0
    if (availabilityUpdatedAt && (!summary.lastUpdatedAt || availabilityUpdatedAt > summary.lastUpdatedAt)) {
      summary.lastUpdatedAt = availabilityUpdatedAt
    }
    summary.typologies.push(typology)
    summaries.set(accommodationId, summary)
  }
  return summaries
}

type AvailabilitySummary = {
  nbAvailable: number
  lastUpdatedAt: Date | null
  typologies: { type: (typeof accommodationTypologies.$inferSelect)['type']; nbAvailable: number | null; nbTotal: number | null }[]
}

/**
 * Résidences du bailleur, dans le périmètre de l'appelant, ayant au moins une typologie :
 * par défaut seulement celles qui font l'objet d'une alerte, toutes avec `onlyWarned: false`.
 */
export async function listAvailabilityToConfirm(ownerId: number, scope: AccommodationScope, { onlyWarned = true } = {}) {
  const residences = await db
    .select({ id: accommodations.id, slug: accommodations.slug, name: accommodations.name, city: cities.name })
    .from(accommodations)
    .leftJoin(accommodationAddresses, mainAddressJoin)
    .leftJoin(cities, eq(cities.id, accommodationAddresses.cityId))
    .where(
      and(
        eq(accommodations.ownerId, ownerId),
        onlyWarned ? isNotNull(accommodations.staleAvailabilityWarnedAt) : undefined,
        scopeAccommodationIdCondition(scope),
        withTypologyCondition,
      ),
    )
    .orderBy(asc(accommodations.name))
  if (residences.length === 0) return []

  const summaries = await loadAvailabilitySummaries(
    residences.map((r) => r.id),
    { includeUnset: true },
  )
  return residences.map((residence) => {
    const summary = summaries.get(residence.id)
    return {
      ...residence,
      nbAvailable: summary?.nbAvailable ?? 0,
      lastUpdatedAt: summary?.lastUpdatedAt ?? null,
      typologies: summary?.typologies ?? [],
    }
  })
}

/** Toutes les typologies sont renseignées : « Rien n'a changé » n'invente aucune valeur. */
export const isFullyFilled = (residence: { typologies: { nbAvailable: number | null }[] }) =>
  residence.typologies.length > 0 && residence.typologies.every((t) => t.nbAvailable !== null)

type ConfirmAvailabilityInput = {
  owner: { id: number; name: string }
  scope: AccommodationScope
  user: { id: string; name: string }
  onlyWarned?: boolean
  /** Seules les disponibilités inchangées depuis cette date sont confirmées : une saisie plus récente n'est jamais écrasée. */
  notUpdatedSince?: Date
  via?: 'email'
}

/**
 * « Rien n'a changé » : horodate les disponibilités, passe les non renseignées à zéro et lève l'alerte.
 * Depuis un e-mail, les résidences dont une typologie n'est pas renseignée sont laissées de côté.
 */
export async function confirmAvailability({ owner, scope, user, onlyWarned = true, notUpdatedSince, via }: ConfirmAvailabilityInput) {
  const listed = await listAvailabilityToConfirm(owner.id, scope, { onlyWarned })
  const residences = via === 'email' ? listed.filter(isFullyFilled) : listed
  if (residences.length === 0) return { confirmed: 0, skipped: 0 }

  const now = new Date()
  const bound = notUpdatedSince && notUpdatedSince < now ? notUpdatedSince : now
  const confirmedIds = await db.transaction(async (tx) => {
    const residenceIds = residences.map((r) => r.id)
    const stamped = await tx
      .update(accommodationTypologies)
      .set({ availabilityUpdatedAt: now, availabilityUpdatedBy: user.id })
      .where(
        and(
          inArray(accommodationTypologies.accommodationId, residenceIds),
          isNotNull(accommodationTypologies.nbAvailable),
          or(isNull(accommodationTypologies.availabilityUpdatedAt), lte(accommodationTypologies.availabilityUpdatedAt, bound)),
        ),
      )
      .returning({ accommodationId: accommodationTypologies.accommodationId })
    const filled = await tx
      .update(accommodationTypologies)
      .set({ nbAvailable: 0, availabilityUpdatedAt: now, availabilityUpdatedBy: user.id })
      .where(and(inArray(accommodationTypologies.accommodationId, residenceIds), isNull(accommodationTypologies.nbAvailable)))
      .returning({ accommodationId: accommodationTypologies.accommodationId })
    const filledIds = new Set(filled.map((row) => row.accommodationId))
    for (const id of filledIds) await recomputeAndPersistAggregates(tx, id)
    const ids = [...new Set([...filledIds, ...stamped.map((row) => row.accommodationId)])]
    if (ids.length > 0) {
      await tx
        .update(accommodations)
        .set({ staleAvailabilityWarnedAt: null, availabilityResetAt: null, updatedAt: now })
        .where(inArray(accommodations.id, ids))
    }
    return new Set(ids)
  })

  for (const residence of residences.filter((r) => confirmedIds.has(r.id))) {
    await resumeIfResolved(residence.id, now)
    await logActivity({
      userId: user.id,
      userName: user.name,
      action: 'accommodation.availability_confirmed',
      entityType: 'accommodation',
      entityName: residence.name,
      ownerId: owner.id,
      ownerName: owner.name,
      metadata: via ? { slug: residence.slug, via } : { slug: residence.slug },
    })
  }

  return { confirmed: confirmedIds.size, skipped: residences.length - confirmedIds.size }
}
