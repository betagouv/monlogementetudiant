import { subDays } from 'date-fns'
import { sql } from 'drizzle-orm'
import { type TStatisticsPeriod, ZStatisticsPeriod } from '~/schemas/statistics/period'
import { db } from '~/server/db'

export { type TStatisticsPeriod, ZStatisticsPeriod }

export const TYPE_VIEWED = 'accommodation.viewed'
export const TYPE_CONSULT_OFFER = 'accommodation.consult_offer'
export const TYPE_SEARCH_CITY = 'search.city'
export const TYPE_SEARCH_DEPARTMENT = 'search.department'

/** `'30d'` → `30`. Le suffixe est fixé par `ZStatisticsPeriod`, le parse ne peut pas échouer. */
export function periodToDays(period: TStatisticsPeriod): number {
  return Number.parseInt(period, 10)
}

/** Période courante : des `days` derniers jours à maintenant. */
export function getDateRange(period: TStatisticsPeriod): { from: Date; to: Date; days: number } {
  const days = periodToDays(period)
  const to = new Date()
  return { from: subDays(to, days), to, days }
}

/** Période immédiatement antérieure, de même durée : sert à calculer les évolutions. */
export function getPreviousDateRange(period: TStatisticsPeriod): { from: Date; to: Date } {
  const days = periodToDays(period)
  const to = subDays(new Date(), days)
  return { from: subDays(to, days), to }
}

export type TAccommodationStatsRow = {
  accommodationId: number
  name: string
  slug: string
  published: boolean
  postalCode: string | null
  cityName: string | null
  cityId: number | null
  departmentId: number | null
  nbViews: number
  nbConsultOffer: number
  nbFavorites: number
}

type ListAccommodationStatsParams = {
  ownerId: number
  period: TStatisticsPeriod
  search?: string
  sort?: 'views_desc' | 'views_asc'
  /** Omis, la requête renvoie toutes les résidences du gestionnaire (export CSV). */
  limit?: number
  offset?: number
}

export async function listAccommodationStats({
  ownerId,
  period,
  search = '',
  sort = 'views_desc',
  limit,
  offset = 0,
}: ListAccommodationStatsParams): Promise<TAccommodationStatsRow[]> {
  const { from, to } = getDateRange(period)
  const fromIso = from.toISOString()
  const toIso = to.toISOString()

  const trimmedSearch = search.trim()
  const searchSql = trimmedSearch ? sql`AND immutable_unaccent(a.name) ILIKE immutable_unaccent(${`%${trimmedSearch}%`})` : sql``
  const orderBy = sort === 'views_asc' ? sql`ORDER BY "nbViews" ASC, a.name ASC` : sql`ORDER BY "nbViews" DESC, a.name ASC`
  const pagination = limit === undefined ? sql`` : sql`LIMIT ${limit} OFFSET ${offset}`

  const rows = await db.execute<TAccommodationStatsRow>(sql`
    SELECT
      a.id::int AS "accommodationId",
      a.name AS "name",
      a.slug AS "slug",
      a.published AS "published",
      addr.postal_code AS "postalCode",
      c.name AS "cityName",
      c.id::int AS "cityId",
      c.department_id::int AS "departmentId",
      (
        SELECT count(*)::int FROM tracking_event te
        WHERE te.accommodation_id = a.id
          AND te.type = ${TYPE_VIEWED}
          AND te.created_at BETWEEN ${fromIso}::timestamptz AND ${toIso}::timestamptz
      ) AS "nbViews",
      (
        SELECT count(*)::int FROM tracking_event te
        WHERE te.accommodation_id = a.id
          AND te.type = ${TYPE_CONSULT_OFFER}
          AND te.created_at BETWEEN ${fromIso}::timestamptz AND ${toIso}::timestamptz
      ) AS "nbConsultOffer",
      (
        SELECT count(*)::int FROM favorite_accommodation fa
        WHERE fa.accommodation_id = a.id
          AND fa.created_at BETWEEN ${fromIso}::timestamptz AND ${toIso}::timestamptz
      ) AS "nbFavorites"
    FROM accommodation a
    LEFT JOIN accommodation_address addr
      ON addr.accommodation_id = a.id AND addr.is_main = true
    LEFT JOIN city c ON c.id = addr.city_id
    WHERE a.owner_id = ${ownerId}
    ${searchSql}
    ${orderBy}
    ${pagination}
  `)

  return [...rows]
}

export type TTerritorySearches = {
  byCity: Map<number, number>
  byDepartment: Map<number, number>
}

export async function countTerritorySearches({
  ownerId,
  period,
}: {
  ownerId: number
  period: TStatisticsPeriod
}): Promise<TTerritorySearches> {
  const { from, to } = getDateRange(period)
  const fromIso = from.toISOString()
  const toIso = to.toISOString()

  const [cityRows, departmentRows] = await Promise.all([
    db.execute<{ id: number; count: number }>(sql`
      SELECT te.city_id::int AS "id", count(*)::int AS "count"
      FROM tracking_event te
      WHERE te.type = ${TYPE_SEARCH_CITY}
        AND te.city_id IN (
          SELECT addr.city_id
          FROM accommodation a
          JOIN accommodation_address addr ON addr.accommodation_id = a.id AND addr.is_main = true
          WHERE a.owner_id = ${ownerId} AND addr.city_id IS NOT NULL
        )
        AND te.created_at BETWEEN ${fromIso}::timestamptz AND ${toIso}::timestamptz
      GROUP BY te.city_id
    `),
    db.execute<{ id: number; count: number }>(sql`
      SELECT te.department_id::int AS "id", count(*)::int AS "count"
      FROM tracking_event te
      WHERE te.type = ${TYPE_SEARCH_DEPARTMENT}
        AND te.department_id IN (
          SELECT c.department_id
          FROM accommodation a
          JOIN accommodation_address addr ON addr.accommodation_id = a.id AND addr.is_main = true
          JOIN city c ON c.id = addr.city_id
          WHERE a.owner_id = ${ownerId}
        )
        AND te.created_at BETWEEN ${fromIso}::timestamptz AND ${toIso}::timestamptz
      GROUP BY te.department_id
    `),
  ])

  return {
    byCity: new Map([...cityRows].map((row) => [row.id, row.count])),
    byDepartment: new Map([...departmentRows].map((row) => [row.id, row.count])),
  }
}
