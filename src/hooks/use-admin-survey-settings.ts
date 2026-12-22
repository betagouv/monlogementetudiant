'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTRPC } from '~/server/trpc/client'

export const useAdminSurveySettings = () => {
  const trpc = useTRPC()
  return useQuery(trpc.admin.surveySettings.list.queryOptions())
}

export const useUpdateAdminSurveySetting = () => {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  return useMutation(
    trpc.admin.surveySettings.update.mutationOptions({
      onSuccess: () => queryClient.invalidateQueries({ queryKey: trpc.admin.surveySettings.list.queryKey() }),
    }),
  )
}
