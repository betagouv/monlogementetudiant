import { cache } from 'react'
import {
  getAnnualUpdateDeadlineLabel,
  getOwnerAnnualUpdateResidences,
  isAnnualUpdateActive,
  summarizeAnnualUpdate,
} from '~/server/annual-update/service'
import { type AccommodationScope, getAccommodationScope } from '~/server/bailleur/accommodation-scope'
import { getBailleurContext } from '~/server/bailleur/get-bailleur-context'
import { getMyAccommodations } from '~/server/bailleur/get-my-accommodations'
import { getOwnerIncompleteAccommodations } from '~/server/bailleur/get-owner-incomplete-accommodations'
import { getOwnerLastAvailabilityUpdate } from '~/server/bailleur/get-owner-last-availability-update'
import { getPlacementSurveyEndDateLabel, isPlacementSurveyPendingForUser } from '~/server/placement-survey/service'
import { isSurveyPendingForUser } from '~/server/scholarship-survey/service'

export const getBailleurDashboardPageContext = cache(async (searchParams: { page?: string; ownerId?: string }) => {
  const ctx = await getBailleurContext(searchParams.ownerId)
  const scope = ctx.hasPermission('manage_residences') ? getAccommodationScope(ctx.session.user.id) : null
  const [accommodations, lastAvailabilityUpdate, incompleteAccommodations, scholarshipSurveyPending, placementSurveyPending] =
    await Promise.all([
      getMyAccommodations({ page: searchParams.page, ownerId: searchParams.ownerId }),
      getOwnerLastAvailabilityUpdate(ctx.owner.id),
      ctx.hasPermission('manage_residences') ? getOwnerIncompleteAccommodations(ctx.owner.id) : [],
      scope ? scope.then((s) => isSurveyPendingForUser(ctx.owner.id, s)) : false,
      scope ? scope.then((s) => isPlacementSurveyPendingForUser(ctx.owner.id, s)) : false,
    ])
  const [placementSurveyEndDate, annualUpdate] = await Promise.all([
    placementSurveyPending ? getPlacementSurveyEndDateLabel() : null,
    scope ? getAnnualUpdateDashboard(ctx.owner.id, scope) : null,
  ])

  return {
    session: ctx.session,
    accommodations,
    lastAvailabilityUpdate,
    incompleteAccommodations,
    scholarshipSurveyPending,
    placementSurveyPending,
    placementSurveyEndDate,
    annualUpdate,
    ctx,
  }
})

async function getAnnualUpdateDashboard(ownerId: number, scope: Promise<AccommodationScope>) {
  if (!(await isAnnualUpdateActive())) return null
  const [residences, deadline] = await Promise.all([
    scope.then((s) => getOwnerAnnualUpdateResidences(ownerId, s)),
    getAnnualUpdateDeadlineLabel(),
  ])
  const summary = summarizeAnnualUpdate(residences)
  return summary.total === 0 ? null : { ...summary, deadline }
}
