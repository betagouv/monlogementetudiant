import { describe, expect, it } from 'vitest'
import { EXPENSE_TYPES, INCOME_TYPES, type TBudgetSimulation } from '~/schemas/budget-simulation'
import { median, summarizeBudgetSimulations } from './budget-simulations'

const zeros = <K extends string>(keys: readonly K[]) => Object.fromEntries(keys.map((key) => [key, 0])) as Record<K, number>
const monthly = <K extends string>(keys: readonly K[]) => Object.fromEntries(keys.map((key) => [key, 'monthly'])) as Record<K, 'monthly'>

const sim = (
  userId: string,
  incomes: Partial<TBudgetSimulation['monthlyIncomes']>,
  expenses: Partial<TBudgetSimulation['monthlyExpenses']>,
  overrides: Partial<TBudgetSimulation> = {},
) => ({
  userId,
  inputs: {
    monthlyIncomes: { ...zeros(INCOME_TYPES), ...incomes },
    monthlyExpenses: { ...zeros(EXPENSE_TYPES), ...expenses },
    incomeFrequencies: monthly(INCOME_TYPES),
    expenseFrequencies: monthly(EXPENSE_TYPES),
    activeIncomeTypes: [...INCOME_TYPES],
    activeExpenseTypes: [...EXPENSE_TYPES],
    ...overrides,
  },
})

describe('median', () => {
  it('gère les effectifs pairs, impairs et vides', () => {
    expect(median([])).toBeNull()
    expect(median([3, 1, 2])).toBe(2)
    expect(median([4, 1, 3, 2])).toBe(3)
  })
})

describe('summarizeBudgetSimulations', () => {
  it('donne une médiane insensible aux saisies aberrantes', () => {
    const overview = summarizeBudgetSimulations([
      sim('a', { salary: 800 }, { housing: 400 }),
      sim('b', { salary: 900 }, { housing: 500 }),
      sim('c', { salary: 100_000 }, { housing: 600 }),
    ])
    expect(overview.incomes).toEqual({ average: 33_900, median: 900 })
    expect(overview.expenses).toEqual({ average: 500, median: 500 })
  })

  it('écarte les simulations vides', () => {
    const overview = summarizeBudgetSimulations([sim('a', { salary: 800 }, {}), sim('a', {}, {}), sim('b', {}, {})])
    expect(overview).toMatchObject({ simulations: 1, students: 1, emptySimulations: 2 })
    expect(overview.incomes.median).toBe(800)
  })

  it('détaille chaque catégorie renseignée, en équivalent mensuel, de la plus fréquente à la moins fréquente', () => {
    const overview = summarizeBudgetSimulations([
      sim('a', { salary: 600, scholarships: 300 }, { housing: 400 }),
      sim(
        'b',
        { scholarships: 500 },
        { housing: 500, cvec: 103 },
        { expenseFrequencies: { ...monthly(EXPENSE_TYPES), cvec: 'yearly' } as TBudgetSimulation['expenseFrequencies'] },
      ),
      // Montant saisi puis catégorie retirée : ne compte pas.
      sim('c', { salary: 700 }, { food: 200 }, { activeExpenseTypes: ['housing'] }),
    ])

    expect(overview.incomeCategories).toEqual([
      { type: 'scholarships', simulations: 2, share: 67, average: 400, median: 400 },
      { type: 'salary', simulations: 2, share: 67, average: 650, median: 650 },
    ])
    expect(overview.expenseCategories).toEqual([
      { type: 'housing', simulations: 2, share: 67, average: 450, median: 450 },
      { type: 'cvec', simulations: 1, share: 33, average: 9, median: 9 },
    ])
  })
})
