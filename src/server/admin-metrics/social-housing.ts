import { addMonths, format } from 'date-fns'
import { and, eq, gte, lt, min, sql } from 'drizzle-orm'
import type { TMonthRange } from '~/schemas/admin-metrics/month-range'
import { listMonths, monthOf, monthStart, share, type TMonth } from '~/server/admin-metrics/months'
import { db } from '~/server/db'
import { accommodations } from '~/server/db/schema/accommodations'
import { departments } from '~/server/db/schema/departments'
import { trackingEvents } from '~/server/db/schema/tracking-events'

const CLICK_TYPE = 'accommodation.social_housing_click'

export type TSocialHousingScope = {
  owners: number
  residences: number
  apartments: number
  totalApartments: number
  share: number | null
}

export type TSocialHousingClickRow = {
  departmentCode: string | null
  departmentName: string | null
  values: number[]
  total: number
}

export type TSocialHousingClicks = {
  months: TMonth[]
  totals: number[]
  total: number
  rows: TSocialHousingClickRow[]
  trackedSince: string | null
}

export const getSocialHousingScope = async (): Promise<TSocialHousingScope> => {
  const social = sql`${accommodations.socialHousingRequired} is true`
  const [row] = await db
    .select({
      owners: sql<number>`count(distinct ${accommodations.ownerId}) filter (where ${social})::int`,
      residences: sql<number>`count(*) filter (where ${social})::int`,
      apartments: sql<number>`coalesce(sum(${accommodations.nbTotalApartments}) filter (where ${social}), 0)::int`,
      totalApartments: sql<number>`coalesce(sum(${accommodations.nbTotalApartments}), 0)::int`,
    })
    .from(accommodations)
    .where(eq(accommodations.published, true))

  const scope = row ?? { owners: 0, residences: 0, apartments: 0, totalApartments: 0 }
  return { ...scope, share: share(scope.apartments, scope.totalApartments) }
}

const sum = (values: number[]) => values.reduce((acc, value) => acc + value, 0)

export const getSocialHousingClicks = async (range: TMonthRange): Promise<TSocialHousingClicks> => {
  const months = listMonths(range)
  const from = monthStart(range.from)
  const to = monthStart(format(addMonths(new Date(`${range.to}-01T00:00:00`), 1), 'yyyy-MM'))
  const month = monthOf(trackingEvents.createdAt)

  const [counts, [first]] = await Promise.all([
    db
      .select({
        month,
        departmentId: trackingEvents.departmentId,
        code: departments.code,
        name: departments.name,
        value: sql<number>`count(*)::int`,
      })
      .from(trackingEvents)
      .leftJoin(departments, eq(departments.id, trackingEvents.departmentId))
      .where(and(eq(trackingEvents.type, CLICK_TYPE), gte(trackingEvents.createdAt, from), lt(trackingEvents.createdAt, to)))
      .groupBy(month, trackingEvents.departmentId, departments.code, departments.name),
    db
      .select({ since: min(trackingEvents.createdAt) })
      .from(trackingEvents)
      .where(eq(trackingEvents.type, CLICK_TYPE)),
  ])

  const byDepartment = new Map<number | null, TSocialHousingClickRow>()
  for (const count of counts) {
    const index = months.indexOf(count.month)
    if (index === -1) continue
    const key = count.code === null ? null : count.departmentId
    const row = byDepartment.get(key) ?? {
      departmentCode: count.code,
      departmentName: count.name,
      values: months.map(() => 0),
      total: 0,
    }
    row.values[index] = (row.values[index] ?? 0) + count.value
    row.total += count.value
    byDepartment.set(key, row)
  }

  const rows = [...byDepartment.values()].sort((a, b) => {
    if (a.departmentCode === null) return 1
    if (b.departmentCode === null) return -1
    return a.departmentCode.localeCompare(b.departmentCode)
  })
  const totals = months.map((_, index) => sum(rows.map((row) => row.values[index] ?? 0)))

  return { months, totals, total: sum(totals), rows, trackedSince: first?.since?.toISOString() ?? null }
}
