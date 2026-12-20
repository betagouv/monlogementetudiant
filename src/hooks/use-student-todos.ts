import { useQuery } from '@tanstack/react-query'
import { useLocalStorage } from 'usehooks-ts'
import { useTRPC } from '~/server/trpc/client'

/** Identifiants des tâches de la to-do étudiante, dans leur ordre d'affichage. */
export const ALL_TODO_IDS = ['simulate-housing-aid', 'anticipate-student-budget', 'submit-applications', 'create-housing-alert'] as const

export type TStudentTodoId = (typeof ALL_TODO_IDS)[number]

const COMPLETED_TODOS_STORAGE_KEY = 'student-completed-todos'

/**
 * État des tâches de la to-do : une tâche est terminée si l'étudiant l'a cochée (localStorage)
 * ou si la donnée correspondante est enregistrée dans son espace (simulation d'aide, budget, alerte).
 * Ces dernières ne peuvent pas être remises « à faire » à la main.
 */
export const useStudentTodos = () => {
  const trpc = useTRPC()
  // initializeWithValue: false → [] au SSR et au 1er rendu client (évite le mismatch d'hydratation).
  const [manuallyCompleted, setManuallyCompleted] = useLocalStorage<string[]>(COMPLETED_TODOS_STORAGE_KEY, [], {
    initializeWithValue: false,
  })
  const { data: status } = useQuery(trpc.student.todoStatus.queryOptions())

  const autoCompletedIds: TStudentTodoId[] = [
    ...(status?.hasHousingAidSimulation ? (['simulate-housing-aid'] as const) : []),
    ...(status?.hasBudgetSimulation ? (['anticipate-student-budget'] as const) : []),
    ...(status?.hasHousingAlert ? (['create-housing-alert'] as const) : []),
  ]

  const completedIds = ALL_TODO_IDS.filter((id) => autoCompletedIds.includes(id) || manuallyCompleted.includes(id))

  const markAsCompleted = (todoId: TStudentTodoId) =>
    setManuallyCompleted((previous) => (previous.includes(todoId) ? previous : [...previous, todoId]))

  const markAsTodo = (todoId: TStudentTodoId) => setManuallyCompleted((previous) => previous.filter((id) => id !== todoId))

  return {
    completedIds,
    isCompleted: (todoId: TStudentTodoId) => completedIds.includes(todoId),
    isAutoCompleted: (todoId: TStudentTodoId) => autoCompletedIds.includes(todoId),
    markAsCompleted,
    markAsTodo,
  }
}
