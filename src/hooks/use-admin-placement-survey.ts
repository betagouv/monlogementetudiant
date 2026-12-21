'use client'

import { useQuery } from '@tanstack/react-query'
import type { PlacementStatusFilter } from '~/server/placement-survey/admin'
import { useTRPC } from '~/server/trpc/client'

export const useAdminPlacementSurveyStats = () => {
  const trpc = useTRPC()
  return useQuery(trpc.admin.placementSurvey.stats.queryOptions())
}

export const useAdminPlacementSurveyList = (params: { status: PlacementStatusFilter; search?: string; page: number }) => {
  const trpc = useTRPC()
  return useQuery(trpc.admin.placementSurvey.list.queryOptions(params))
}
