import { beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_BUDGET_SIMULATOR_STATE } from '~/components/budget-simulation/budget-simulator-context'
import type { HelpSimulatorFormData } from '~/components/helps-simulator/help-simulator-schema'
import { budgetSimulations, housingAidSimulations } from '~/server/db/schema'
import { createAlert, createUser } from './fixtures/factories'
import './helpers/setup-integration'
import { authenticatedCaller, caller } from './helpers/test-caller'
import { getTestDb } from './helpers/test-db'

const aidInputs: HelpSimulatorFormData = {
  age: 20,
  status: ['student'],
  monthlyIncome: 800,
  monthlyRent: 500,
  rentUnknown: false,
  city: 'Paris',
  hasGuarantor: 'no',
}

beforeEach(async () => {
  await createUser({ id: 'test-user-id' })
  await createUser({ id: 'test-user-id-2' })
})

describe('student.todoStatus', () => {
  it('exige une authentification', async () => {
    await expect(caller.student.todoStatus()).rejects.toThrow('UNAUTHORIZED')
  })

  it('renvoie tout à false sans donnée enregistrée', async () => {
    expect(await authenticatedCaller.student.todoStatus()).toEqual({
      hasHousingAidSimulation: false,
      hasBudgetSimulation: false,
      hasHousingAlert: false,
    })
  })

  it('détecte simulation d’aide, budget et alerte enregistrés', async () => {
    const db = getTestDb()
    await db.insert(housingAidSimulations).values({ userId: 'test-user-id', inputs: aidInputs })
    await db.insert(budgetSimulations).values({ userId: 'test-user-id', inputs: DEFAULT_BUDGET_SIMULATOR_STATE })
    await createAlert({ userId: 'test-user-id', maxPrice: 600 })

    expect(await authenticatedCaller.student.todoStatus()).toEqual({
      hasHousingAidSimulation: true,
      hasBudgetSimulation: true,
      hasHousingAlert: true,
    })
  })

  it('ignore les données des autres étudiants', async () => {
    const db = getTestDb()
    await db.insert(housingAidSimulations).values({ userId: 'test-user-id-2', inputs: aidInputs })
    await db.insert(budgetSimulations).values({ userId: 'test-user-id-2', inputs: DEFAULT_BUDGET_SIMULATOR_STATE })
    await createAlert({ userId: 'test-user-id-2', maxPrice: 600 })

    expect(await authenticatedCaller.student.todoStatus()).toEqual({
      hasHousingAidSimulation: false,
      hasBudgetSimulation: false,
      hasHousingAlert: false,
    })
  })
})
