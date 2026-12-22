import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslations } from 'next-intl'
import { createToast } from '~/components/ui/createToast'
import { useTRPC } from '~/server/trpc/client'

interface UseSaveBudgetSimulationOptions {
  silent?: boolean
}

const useInvalidateBudgetSimulation = () => {
  const queryClient = useQueryClient()
  const trpc = useTRPC()

  return async () => {
    await queryClient.invalidateQueries({ queryKey: trpc.budgetSimulation.get.queryKey() })
    await queryClient.invalidateQueries({ queryKey: trpc.student.todoStatus.queryKey() })
  }
}

/** Enregistrement volontaire : ouvre une nouvelle version, la précédente reste en historique. */
export const useSaveBudgetSimulation = (options?: UseSaveBudgetSimulationOptions) => {
  const t = useTranslations('budgetSimulator.summary')
  const trpc = useTRPC()
  const invalidate = useInvalidateBudgetSimulation()

  const { mutateAsync, isPending } = useMutation(
    trpc.budgetSimulation.save.mutationOptions({
      onSuccess: async () => {
        await invalidate()
        if (!options?.silent) {
          createToast({
            priority: 'success',
            message: t('saveSuccessToast'),
          })
        }
      },
      onError: (error) => {
        createToast({
          priority: 'error',
          message: error.message || t('saveErrorToast'),
        })
      },
    }),
  )

  return {
    mutateAsync,
    isLoading: isPending,
  }
}

/** Sauvegarde automatique de l'espace étudiant : met à jour la version courante. */
export const useAutosaveBudgetSimulation = () => {
  const t = useTranslations('budgetSimulator.summary')
  const trpc = useTRPC()
  const invalidate = useInvalidateBudgetSimulation()

  const { mutateAsync } = useMutation(
    trpc.budgetSimulation.autosave.mutationOptions({
      onSuccess: invalidate,
      onError: (error) => {
        createToast({
          priority: 'error',
          message: error.message || t('saveErrorToast'),
        })
      },
    }),
  )

  return { mutateAsync }
}
