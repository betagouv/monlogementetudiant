import { eq } from 'drizzle-orm'
import { helpSimulatorSchema } from '~/components/helps-simulator/help-simulator-schema'
import { ZBudgetSimulation } from '~/schemas/budget-simulation'
import { summarizeBudgetSimulations } from '~/server/admin/budget-simulations'
import { groupSimulationsByCity, summarizeByStatus, summarizeSimulations } from '~/server/admin/simulations-by-city'
import { db } from '~/server/db'
import { budgetSimulations, cities, housingAidSimulations } from '~/server/db/schema'
import { adminProcedure, createTRPCRouter } from '../init'

// Les inputs invalides (anciens formats) sont ignorés plutôt que de faire échouer la page.
export const adminSimulationsRouter = createTRPCRouter({
  overview: adminProcedure.query(async () => {
    const [budgetRows, housingRows, universityCities] = await Promise.all([
      db.select({ userId: budgetSimulations.userId, inputs: budgetSimulations.inputs }).from(budgetSimulations),
      db.select({ userId: housingAidSimulations.userId, inputs: housingAidSimulations.inputs }).from(housingAidSimulations),
      db.select({ name: cities.name, popular: cities.popular }).from(cities).where(eq(cities.popular, true)),
    ])

    const budget = summarizeBudgetSimulations(
      budgetRows.flatMap((row) => {
        const parsed = ZBudgetSimulation.safeParse(row.inputs)
        return parsed.success ? [{ userId: row.userId, inputs: parsed.data }] : []
      }),
    )

    const housingSimulations = housingRows.flatMap((row) => {
      const parsed = helpSimulatorSchema.safeParse(row.inputs)
      return parsed.success ? [{ userId: row.userId, inputs: parsed.data }] : []
    })

    return {
      budget,
      housingAid: {
        ...summarizeSimulations(housingSimulations),
        byStatus: summarizeByStatus(housingSimulations),
        // Seules les grandes villes universitaires (villes « populaires » du référentiel) sont signalées.
        byCity: groupSimulationsByCity(housingSimulations, universityCities),
      },
    }
  }),
})
