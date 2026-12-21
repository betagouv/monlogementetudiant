import { TRPCError } from '@trpc/server'
import { and, asc, eq, inArray, isNotNull } from 'drizzle-orm'
import {
  EMPTY_PLACEMENT_OWNER_ANSWER,
  isPlacementAnswerFilled,
  isPlacementAnswerStarted,
  isPlacementOwnerAnswerSufficient,
  type TPlacementSurveyAnswer,
  type TPlacementSurveyOwnerAnswer,
} from '~/schemas/placement-survey'
import { type AccommodationScope, scopeAccommodationIdCondition } from '~/server/bailleur/accommodation-scope'
import { db } from '~/server/db'
import { accommodations } from '~/server/db/schema/accommodations'
import { placementSurveyAnswers, placementSurveyOwners } from '~/server/db/schema/placement-survey'
import { eligibleResidenceCondition } from '~/server/scholarship-survey/service'
import { getSurveySetting, isSurveyActive } from '~/server/surveys/settings'
import { formatLongDay } from '~/utils/formatDate'

export const PLACEMENT_SURVEY_SCHOOL_YEAR = '2026-2027'

export const isPlacementSurveyActive = (): Promise<boolean> => isSurveyActive('placement')

export type PlacementSurveyResidence = {
  id: number
  name: string
  capacity: number | null
  answer: TPlacementSurveyAnswer | null
}

type WriteParams = {
  ownerId: number
  scope: AccommodationScope
  userId: string
  answers: TPlacementSurveyAnswer[]
  owner: TPlacementSurveyOwnerAnswer | null
}

const ALL: AccommodationScope = { kind: 'all' }

export async function getPlacementSurveyResidences(ownerId: number, scope: AccommodationScope): Promise<PlacementSurveyResidence[]> {
  const rows = await db
    .select({
      id: accommodations.id,
      name: accommodations.name,
      capacity: accommodations.nbTotalApartments,
      allocatedCount: placementSurveyAnswers.allocatedCount,
      mleCount: placementSurveyAnswers.mleCount,
      notTracked: placementSurveyAnswers.notTracked,
    })
    .from(accommodations)
    .leftJoin(placementSurveyAnswers, eq(placementSurveyAnswers.accommodationId, accommodations.id))
    .where(and(eq(accommodations.ownerId, ownerId), eligibleResidenceCondition(), scopeAccommodationIdCondition(scope)))
    .orderBy(asc(accommodations.name), asc(accommodations.id))

  return rows.map(({ id, name, capacity, allocatedCount, mleCount, notTracked }) => ({
    id,
    name,
    capacity,
    answer: notTracked === null ? null : { accommodationId: id, allocatedCount, mleCount, notTracked },
  }))
}

export async function getPlacementSurveyOwner(ownerId: number): Promise<{ answer: TPlacementSurveyOwnerAnswer; completedAt: Date | null }> {
  const row = await db.query.placementSurveyOwners.findFirst({ where: eq(placementSurveyOwners.ownerId, ownerId) })
  if (!row) return { answer: EMPTY_PLACEMENT_OWNER_ANSWER, completedAt: null }
  const { globalAllocatedCount, globalMleCount, globalMleRate, sourceUnknown, comment, completedAt } = row
  return { answer: { globalAllocatedCount, globalMleCount, globalMleRate, sourceUnknown, comment }, completedAt }
}

export async function savePlacementSurvey({ ownerId, scope, userId, answers, owner }: WriteParams): Promise<void> {
  if (answers.length > 0) {
    const allowed = new Set((await getPlacementSurveyResidences(ownerId, scope)).map((r) => r.id))
    if (answers.some((a) => !allowed.has(a.accommodationId))) {
      throw new TRPCError({ code: 'FORBIDDEN', message: 'Résidence hors du périmètre de l’enquête' })
    }
  }

  const started = answers.filter(isPlacementAnswerStarted)
  const cleared = answers.filter((a) => !isPlacementAnswerStarted(a)).map((a) => a.accommodationId)

  await db.transaction(async (tx) => {
    if (cleared.length > 0) {
      await tx.delete(placementSurveyAnswers).where(inArray(placementSurveyAnswers.accommodationId, cleared))
    }
    for (const a of started) {
      const values = { allocatedCount: a.allocatedCount, mleCount: a.mleCount, notTracked: a.notTracked, updatedByUserId: userId }
      await tx
        .insert(placementSurveyAnswers)
        .values({ accommodationId: a.accommodationId, ...values })
        .onConflictDoUpdate({ target: placementSurveyAnswers.accommodationId, set: { ...values, updatedAt: new Date() } })
    }
    if (owner) {
      const values = { ...owner, comment: owner.comment?.trim() || null, updatedByUserId: userId, updatedAt: new Date() }
      await tx
        .insert(placementSurveyOwners)
        .values({ ownerId, ...values })
        .onConflictDoUpdate({ target: placementSurveyOwners.ownerId, set: values })
    }
  })
}

const missingResidences = (residences: PlacementSurveyResidence[]) =>
  residences.filter((r) => !r.answer || !isPlacementAnswerFilled(r.answer)).map(({ id, name }) => ({ id, name }))

export async function submitPlacementSurvey(
  params: WriteParams,
): Promise<{ missing: { id: number; name: string }[]; ownerCompleted: boolean }> {
  await savePlacementSurvey(params)
  const { answer, completedAt } = await getPlacementSurveyOwner(params.ownerId)
  const globalSufficient = isPlacementOwnerAnswerSufficient(answer)
  const ownerResidences = await getPlacementSurveyResidences(params.ownerId, ALL)
  const ownerFilled = globalSufficient || (ownerResidences.length > 0 && missingResidences(ownerResidences).length === 0)

  if (ownerFilled && !completedAt) {
    await db
      .insert(placementSurveyOwners)
      .values({ ownerId: params.ownerId, completedAt: new Date(), completedByUserId: params.userId })
      .onConflictDoUpdate({
        target: placementSurveyOwners.ownerId,
        set: { completedAt: new Date(), completedByUserId: params.userId },
      })
  }

  const missing = globalSufficient ? [] : missingResidences(await getPlacementSurveyResidences(params.ownerId, params.scope))
  return { missing, ownerCompleted: ownerFilled || !!completedAt }
}

export async function isPlacementSurveyCompleted(ownerId: number): Promise<boolean> {
  const row = await db.query.placementSurveyOwners.findFirst({
    where: and(eq(placementSurveyOwners.ownerId, ownerId), isNotNull(placementSurveyOwners.completedAt)),
    columns: { id: true },
  })
  return !!row
}

export async function isPlacementSurveyPendingForUser(ownerId: number, scope: AccommodationScope): Promise<boolean> {
  if (!(await isPlacementSurveyActive())) return false
  if (await isPlacementSurveyCompleted(ownerId)) return false
  return (await getPlacementSurveyResidences(ownerId, scope)).length > 0
}

export async function getPlacementSurveyEndDateLabel(): Promise<string | null> {
  const { endDate } = await getSurveySetting('placement')
  return endDate ? formatLongDay(new Date(`${endDate}T12:00:00Z`)) : null
}
