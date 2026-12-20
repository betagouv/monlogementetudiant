import { EXPENSE_TYPES, INCOME_TYPES, type TBudgetSimulation, type TExpenseType, type TIncomeType } from '~/schemas/budget-simulation'
import { getMonthlyEquivalent } from '~/utils/budget-amount'
import { computeBudgetTotals } from '~/utils/budget-totals'

export type BudgetSimulation = { userId: string; inputs: TBudgetSimulation }

export type AmountStats = { average: number | null; median: number | null }

export type BudgetCategoryRow<T extends string> = AmountStats & {
  type: T
  // Simulations où la catégorie est renseignée (montant > 0).
  simulations: number
  // Part des simulations analysées, en %.
  share: number
}

export type BudgetOverview = {
  simulations: number
  students: number
  // Simulations restées vides (aucun montant saisi), exclues de tous les indicateurs.
  emptySimulations: number
  incomes: AmountStats
  expenses: AmountStats
  balance: AmountStats
  incomeCategories: BudgetCategoryRow<TIncomeType>[]
  expenseCategories: BudgetCategoryRow<TExpenseType>[]
}

const average = (values: number[]) => (values.length === 0 ? null : Math.round(values.reduce((sum, v) => sum + v, 0) / values.length))

export function median(values: number[]) {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return Math.round(sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle])
}

const stats = (values: number[]): AmountStats => ({ average: average(values), median: median(values) })

function summarizeCategories<T extends string>(
  simulations: TBudgetSimulation[],
  types: readonly T[],
  amountOf: (inputs: TBudgetSimulation, type: T) => number,
): BudgetCategoryRow<T>[] {
  return types
    .map((type) => {
      const amounts = simulations.map((inputs) => amountOf(inputs, type)).filter((amount) => amount > 0)
      return {
        type,
        simulations: amounts.length,
        share: simulations.length === 0 ? 0 : Math.round((amounts.length / simulations.length) * 100),
        ...stats(amounts),
      }
    })
    .filter((row) => row.simulations > 0)
    .sort((a, b) => b.simulations - a.simulations)
}

/**
 * Indicateurs du simulateur de budget, en équivalent mensuel. Toutes les versions comptent, mais les simulations
 * vides (créées par « Réinitialiser » puis jamais remplies) sont écartées : elles tireraient moyenne et médiane vers 0.
 * La médiane est donnée avec la moyenne car quelques saisies aberrantes suffisent à fausser cette dernière.
 */
export function summarizeBudgetSimulations(rows: BudgetSimulation[]): BudgetOverview {
  const withTotals = rows.map((row) => ({ ...row, totals: computeBudgetTotals(row.inputs) }))
  const filled = withTotals.filter(({ totals }) => totals.totalIncomes > 0 || totals.totalExpenses > 0)
  const inputs = filled.map((row) => row.inputs)

  return {
    simulations: filled.length,
    students: new Set(filled.map((row) => row.userId)).size,
    emptySimulations: rows.length - filled.length,
    incomes: stats(filled.map(({ totals }) => totals.totalIncomes)),
    expenses: stats(filled.map(({ totals }) => totals.totalExpenses)),
    balance: stats(filled.map(({ totals }) => totals.remainingBalance)),
    incomeCategories: summarizeCategories(inputs, INCOME_TYPES, (simulation, type) =>
      simulation.activeIncomeTypes.includes(type)
        ? getMonthlyEquivalent(simulation.monthlyIncomes[type], simulation.incomeFrequencies[type])
        : 0,
    ),
    expenseCategories: summarizeCategories(inputs, EXPENSE_TYPES, (simulation, type) =>
      simulation.activeExpenseTypes.includes(type)
        ? getMonthlyEquivalent(simulation.monthlyExpenses[type], simulation.expenseFrequencies[type])
        : 0,
    ),
  }
}
