import { and, eq, gte, lte, min, sql } from 'drizzle-orm'
import { EMonthlyMetric } from '~/enums/monthly-metric'
import type { TMonthRange } from '~/schemas/admin-metrics/month-range'
import { listMonths, share, type TMonth } from '~/server/admin-metrics/months'
import { db } from '~/server/db'
import { accommodations } from '~/server/db/schema/accommodations'
import { monthlyMetrics } from '~/server/db/schema/admin-metrics'
import { departments } from '~/server/db/schema/departments'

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
  trackedSince: TMonth | null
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
  const isClick = and(eq(monthlyMetrics.metric, EMonthlyMetric.SOCIAL_HOUSING_CLICK), eq(monthlyMetrics.scope, 'department'))

  const [counts, [first]] = await Promise.all([
    db
      .select({
        month: monthlyMetrics.month,
        departmentId: monthlyMetrics.scopeId,
        code: departments.code,
        name: departments.name,
        value: monthlyMetrics.value,
      })
      .from(monthlyMetrics)
      .leftJoin(departments, eq(departments.id, monthlyMetrics.scopeId))
      .where(and(isClick, gte(monthlyMetrics.month, range.from), lte(monthlyMetrics.month, range.to))),
    db
      .select({ since: min(monthlyMetrics.month) })
      .from(monthlyMetrics)
      .where(isClick),
  ])

  const byDepartment = new Map<number | null, TSocialHousingClickRow>()
  for (const count of counts) {
    const index = months.indexOf(count.month)
    if (index === -1) continue
    const key = count.code === null ? null : count.departmentId
    const row = byDepartment.get(key) ?? {
      departmentCode: count.code,
      departmentName: count.code === null ? null : count.name,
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

  return { months, totals, total: sum(totals), rows, trackedSince: first?.since ?? null }
}
