'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTRPC } from '~/server/trpc/client'

export const useAdminAnnualUpdateStats = () => {
  const trpc = useTRPC()
  return useQuery(trpc.admin.annualUpdate.stats.queryOptions())
}

export const useAdminKeyInfoSnapshots = () => {
  const trpc = useTRPC()
  return useQuery(trpc.admin.annualUpdate.snapshots.queryOptions())
}

export const useTakeKeyInfoSnapshot = () => {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  return useMutation(
    trpc.admin.annualUpdate.takeSnapshot.mutationOptions({
      onSuccess: () => queryClient.invalidateQueries({ queryKey: trpc.admin.annualUpdate.snapshots.queryKey() }),
    }),
  )
}
