import { and, asc, count, countDistinct, eq, ilike, isNotNull, isNull, or, type SQL } from 'drizzle-orm'
import { db } from '~/server/db'
import { accommodationAddresses } from '~/server/db/schema/accommodation-addresses'
import { accommodations } from '~/server/db/schema/accommodations'
import { user } from '~/server/db/schema/auth'
import { cities } from '~/server/db/schema/cities'
import { owners } from '~/server/db/schema/owners'
import { placementSurveyAnswers, placementSurveyOwners } from '~/server/db/schema/placement-survey'
import { eligibleResidenceCondition } from '~/server/scholarship-survey/service'

export const PLACEMENT_STATUS_FILTERS = ['all', 'answered', 'unanswered'] as const
export type PlacementStatusFilter = (typeof PLACEMENT_STATUS_FILTERS)[number]

export type PlacementAdminRow = {
  accommodationId: number
  accommodationName: string
  city: string | null
  capacity: number | null
  ownerId: number
  ownerName: string
  allocatedCount: number | null
  mleCount: number | null
  notTracked: boolean | null
  updatedAt: Date | null
  updatedBy: string | null
  ownerGlobalAllocatedCount: number | null
  ownerGlobalMleCount: number | null
  ownerGlobalMleRate: number | null
  ownerSourceUnknown: boolean | null
  ownerComment: string | null
  ownerCompletedAt: Date | null
}

const ADMIN_PAGE_SIZE = 20

const statusCondition = (status: PlacementStatusFilter): SQL | undefined => {
  if (status === 'answered') return isNotNull(placementSurveyAnswers.id)
  if (status === 'unanswered') return isNull(placementSurveyAnswers.id)
  return undefined
}

const searchCondition = (search?: string): SQL | undefined => {
  const term = search?.trim()
  if (!term) return undefined
  return or(ilike(accommodations.name, `%${term}%`), ilike(owners.name, `%${term}%`))
}

export async function listPlacementSurveyRows(params: {
  status: PlacementStatusFilter
  search?: string
  page?: number
}): Promise<{ rows: PlacementAdminRow[]; total: number; pageCount: number }> {
  const where = and(eligibleResidenceCondition(), statusCondition(params.status), searchCondition(params.search))

  const [countRow] = await db
    .select({ total: count() })
    .from(accommodations)
    .innerJoin(owners, eq(owners.id, accommodations.ownerId))
    .leftJoin(placementSurveyAnswers, eq(placementSurveyAnswers.accommodationId, accommodations.id))
    .where(where)
  const total = countRow?.total ?? 0

  const query = db
    .select({
      accommodationId: accommodations.id,
      accommodationName: accommodations.name,
      city: cities.name,
      capacity: accommodations.nbTotalApartments,
      ownerId: owners.id,
      ownerName: owners.name,
      allocatedCount: placementSurveyAnswers.allocatedCount,
      mleCount: placementSurveyAnswers.mleCount,
      notTracked: placementSurveyAnswers.notTracked,
      updatedAt: placementSurveyAnswers.updatedAt,
      updatedBy: user.email,
      ownerGlobalAllocatedCount: placementSurveyOwners.globalAllocatedCount,
      ownerGlobalMleCount: placementSurveyOwners.globalMleCount,
      ownerGlobalMleRate: placementSurveyOwners.globalMleRate,
      ownerSourceUnknown: placementSurveyOwners.sourceUnknown,
      ownerComment: placementSurveyOwners.comment,
      ownerCompletedAt: placementSurveyOwners.completedAt,
    })
    .from(accommodations)
    .innerJoin(owners, eq(owners.id, accommodations.ownerId))
    .leftJoin(placementSurveyAnswers, eq(placementSurveyAnswers.accommodationId, accommodations.id))
    .leftJoin(
      accommodationAddresses,
      and(eq(accommodationAddresses.accommodationId, accommodations.id), eq(accommodationAddresses.isMain, true)),
    )
    .leftJoin(cities, eq(cities.id, accommodationAddresses.cityId))
    .leftJoin(user, eq(user.id, placementSurveyAnswers.updatedByUserId))
    .leftJoin(placementSurveyOwners, eq(placementSurveyOwners.ownerId, owners.id))
    .where(where)
    .orderBy(asc(owners.name), asc(accommodations.name), asc(accommodations.id))
    .$dynamic()

  const rows = params.page ? await query.limit(ADMIN_PAGE_SIZE).offset((params.page - 1) * ADMIN_PAGE_SIZE) : await query

  return { rows, total, pageCount: Math.ceil(total / ADMIN_PAGE_SIZE) }
}

export async function getPlacementSurveyStats(): Promise<{
  ownersCompleted: number
  ownersTotal: number
  residencesFilled: number
  residencesTotal: number
}> {
  const [row] = await db
    .select({
      ownersTotal: countDistinct(owners.id),
      ownersCompleted: countDistinct(placementSurveyOwners.ownerId),
      residencesTotal: count(accommodations.id),
      residencesFilled: count(placementSurveyAnswers.id),
    })
    .from(accommodations)
    .innerJoin(owners, eq(owners.id, accommodations.ownerId))
    .leftJoin(placementSurveyAnswers, eq(placementSurveyAnswers.accommodationId, accommodations.id))
    .leftJoin(placementSurveyOwners, and(eq(placementSurveyOwners.ownerId, owners.id), isNotNull(placementSurveyOwners.completedAt)))
    .where(eligibleResidenceCondition())

  return {
    ownersCompleted: row?.ownersCompleted ?? 0,
    ownersTotal: row?.ownersTotal ?? 0,
    residencesFilled: row?.residencesFilled ?? 0,
    residencesTotal: row?.residencesTotal ?? 0,
  }
}
