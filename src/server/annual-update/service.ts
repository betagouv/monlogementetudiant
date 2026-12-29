import { and, asc, desc, eq, inArray, type SQL } from 'drizzle-orm'
import { type AccommodationScope, scopeAccommodationIdCondition } from '~/server/bailleur/accommodation-scope'
import { db } from '~/server/db'
import { accommodationAddresses } from '~/server/db/schema/accommodation-addresses'
import { accommodationTypologies } from '~/server/db/schema/accommodation-typologies'
import { accommodations } from '~/server/db/schema/accommodations'
import { annualRentConfirmations, keyInfoSnapshots } from '~/server/db/schema/annual-update'
import { cities } from '~/server/db/schema/cities'
import { departments } from '~/server/db/schema/departments'
import { eligibleResidenceCondition } from '~/server/scholarship-survey/service'
import { getSurveySetting, isSurveyActive } from '~/server/surveys/settings'
import { formatDay } from '~/utils/formatDate'
import { getMissingKeyInfo, type TKeyInfoItem } from './key-info'

export const ANNUAL_UPDATE_YEAR = 2027

export const isAnnualUpdateActive = (): Promise<boolean> => isSurveyActive('annual_update')

export type AnnualUpdateResidence = {
  id: number
  slug: string
  name: string
  city: string | null
  departmentCode: string | null
  capacity: number | null
  rentsConfirmed: boolean
  missingKeyInfo: TKeyInfoItem[]
}

async function loadResidences(where: SQL | undefined): Promise<AnnualUpdateResidence[]> {
  const rows = await db
    .select({
      id: accommodations.id,
      slug: accommodations.slug,
      name: accommodations.name,
      city: cities.name,
      departmentCode: departments.code,
      capacity: accommodations.nbTotalApartments,
      residenceType: accommodations.residenceType,
      targetAudience: accommodations.targetAudience,
      nbAccessibleApartments: accommodations.nbAccessibleApartments,
      socialHousingRequired: accommodations.socialHousingRequired,
      scholarshipHoldersPriority: accommodations.scholarshipHoldersPriority,
      imagesUrls: accommodations.imagesUrls,
      confirmationId: annualRentConfirmations.id,
    })
    .from(accommodations)
    .leftJoin(
      accommodationAddresses,
      and(eq(accommodationAddresses.accommodationId, accommodations.id), eq(accommodationAddresses.isMain, true)),
    )
    .leftJoin(cities, eq(cities.id, accommodationAddresses.cityId))
    .leftJoin(departments, eq(departments.id, cities.departmentId))
    .leftJoin(
      annualRentConfirmations,
      and(eq(annualRentConfirmations.accommodationId, accommodations.id), eq(annualRentConfirmations.year, ANNUAL_UPDATE_YEAR)),
    )
    .where(and(eligibleResidenceCondition(), where))
    .orderBy(asc(accommodations.name), asc(accommodations.id))

  const ids = rows.map((r) => r.id)
  const typologies =
    ids.length === 0
      ? []
      : await db
          .select({
            accommodationId: accommodationTypologies.accommodationId,
            superficieMin: accommodationTypologies.superficieMin,
            superficieMax: accommodationTypologies.superficieMax,
          })
          .from(accommodationTypologies)
          .where(inArray(accommodationTypologies.accommodationId, ids))
  const typologiesById = Map.groupBy(typologies, (t) => t.accommodationId)

  return rows.map(
    ({
      confirmationId,
      residenceType,
      targetAudience,
      nbAccessibleApartments,
      socialHousingRequired,
      scholarshipHoldersPriority,
      imagesUrls,
      ...r
    }) => ({
      ...r,
      rentsConfirmed: confirmationId !== null,
      missingKeyInfo: getMissingKeyInfo({
        residenceType,
        targetAudience,
        nbAccessibleApartments,
        socialHousingRequired,
        scholarshipHoldersPriority,
        imagesUrls,
        typologies: typologiesById.get(r.id) ?? [],
      }),
    }),
  )
}

export const isResidenceUpToDate = (r: AnnualUpdateResidence) => r.rentsConfirmed && r.missingKeyInfo.length === 0

export function getOwnerAnnualUpdateResidences(ownerId: number, scope: AccommodationScope): Promise<AnnualUpdateResidence[]> {
  return loadResidences(and(eq(accommodations.ownerId, ownerId), scopeAccommodationIdCondition(scope)))
}

export async function isAnnualUpdatePendingForUser(ownerId: number, scope: AccommodationScope): Promise<boolean> {
  if (!(await isAnnualUpdateActive())) return false
  return (await getOwnerAnnualUpdateResidences(ownerId, scope)).some((r) => !isResidenceUpToDate(r))
}

export async function getResidenceAnnualUpdate(accommodationId: number): Promise<AnnualUpdateResidence | null> {
  const [residence] = await loadResidences(eq(accommodations.id, accommodationId))
  return residence ?? null
}

export async function getAnnualUpdateDeadlineLabel(): Promise<string | null> {
  const { endDate } = await getSurveySetting('annual_update')
  return endDate ? formatDay(new Date(`${endDate}T12:00:00Z`)) : null
}

export type AnnualUpdateSummary = { total: number; rentsConfirmed: number; keyInfoIncomplete: number; upToDate: number }

export const summarizeAnnualUpdate = (residences: AnnualUpdateResidence[]): AnnualUpdateSummary => ({
  total: residences.length,
  rentsConfirmed: residences.filter((r) => r.rentsConfirmed).length,
  keyInfoIncomplete: residences.filter((r) => r.missingKeyInfo.length > 0).length,
  upToDate: residences.filter(isResidenceUpToDate).length,
})

export async function confirmAnnualRentsIfActive(accommodationId: number, userId: string): Promise<void> {
  if (!(await isAnnualUpdateActive())) return
  await db
    .insert(annualRentConfirmations)
    .values({ accommodationId, year: ANNUAL_UPDATE_YEAR, confirmedByUserId: userId })
    .onConflictDoUpdate({
      target: [annualRentConfirmations.accommodationId, annualRentConfirmations.year],
      set: { confirmedAt: new Date(), confirmedByUserId: userId },
    })
}

export type AnnualUpdateStats = {
  residencesTotal: number
  apartmentsTotal: number
  rentsConfirmedResidences: number
  rentsConfirmedApartments: number
  residencesComplete: number
  apartmentsComplete: number
}

export async function getAnnualUpdateStats(): Promise<AnnualUpdateStats> {
  const residences = await loadResidences(undefined)
  const apartments = (list: AnnualUpdateResidence[]) => list.reduce((sum, r) => sum + (r.capacity ?? 0), 0)
  const confirmed = residences.filter((r) => r.rentsConfirmed)
  const complete = residences.filter((r) => r.missingKeyInfo.length === 0)
  return {
    residencesTotal: residences.length,
    apartmentsTotal: apartments(residences),
    rentsConfirmedResidences: confirmed.length,
    rentsConfirmedApartments: apartments(confirmed),
    residencesComplete: complete.length,
    apartmentsComplete: apartments(complete),
  }
}

export async function takeKeyInfoSnapshot(trigger: 'activation' | 'manual', userId: string): Promise<void> {
  const stats = await getAnnualUpdateStats()
  await db.insert(keyInfoSnapshots).values({ year: ANNUAL_UPDATE_YEAR, trigger, takenByUserId: userId, ...stats })
}

export function listKeyInfoSnapshots() {
  return db.query.keyInfoSnapshots.findMany({
    where: eq(keyInfoSnapshots.year, ANNUAL_UPDATE_YEAR),
    orderBy: desc(keyInfoSnapshots.takenAt),
  })
}
