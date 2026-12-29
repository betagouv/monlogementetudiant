import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { EMonthlyMetric } from '~/enums/monthly-metric'
import { captureMonthlyMetrics } from '~/server/admin-metrics/capture'
import { getSocialHousingClicks, getSocialHousingScope } from '~/server/admin-metrics/social-housing'
import { monthlyMetrics, trackingEvents } from '~/server/db/schema'
import { createAcademy, createAccommodation, createDepartment, createOwner, createTrackingEvent } from './fixtures/factories'
import { adminCaller, ownerCaller } from './helpers/test-caller'
import { getTestDb } from './helpers/test-db'
import './helpers/setup-integration'

const CLICK = 'accommodation.social_housing_click'
const range = { from: '2026-10', to: '2026-12' }

describe('getSocialHousingScope', () => {
  it('ne compte que les résidences publiées qui exigent une demande de logement social', async () => {
    const ownerA = await createOwner({ name: 'Bailleur A', slug: 'bailleur-a' })
    const ownerB = await createOwner({ name: 'Bailleur B', slug: 'bailleur-b' })
    await createAccommodation({ ownerId: ownerA.id, socialHousingRequired: true, nbTotalApartments: 100 })
    await createAccommodation({ ownerId: ownerA.id, socialHousingRequired: true, nbTotalApartments: null })
    await createAccommodation({ ownerId: ownerB.id, socialHousingRequired: true, nbTotalApartments: 50 })
    await createAccommodation({ ownerId: ownerB.id, socialHousingRequired: true, nbTotalApartments: 999, published: false })
    await createAccommodation({ ownerId: ownerB.id, socialHousingRequired: false, nbTotalApartments: 150 })

    expect(await getSocialHousingScope()).toEqual({ owners: 2, residences: 3, apartments: 150, totalApartments: 300, share: 0.5 })
  })

  it('renvoie une part nulle sans logement publié', async () => {
    expect(await getSocialHousingScope()).toEqual({ owners: 0, residences: 0, apartments: 0, totalApartments: 0, share: null })
  })
})

describe('relevé mensuel des clics de demande de logement social', () => {
  it('relève les clics par mois de Paris et par département, département inconnu compris', async () => {
    const academy = await createAcademy()
    const aube = await createDepartment({ academyId: academy.id, name: 'Aube', code: '10' })
    await createTrackingEvent({ type: CLICK, departmentId: aube.id, createdAt: new Date('2026-10-31T23:30:00Z') })
    await createTrackingEvent({ type: CLICK, departmentId: aube.id, createdAt: new Date('2026-11-02T10:00:00Z') })
    await createTrackingEvent({ type: CLICK, departmentId: aube.id, createdAt: new Date('2026-10-20T10:00:00Z') })
    await createTrackingEvent({ type: CLICK, createdAt: new Date('2026-11-06T10:00:00Z') })
    await createTrackingEvent({ type: 'accommodation.consult_offer', departmentId: aube.id, createdAt: new Date('2026-11-03T10:00:00Z') })

    await captureMonthlyMetrics({ backfillMonths: 1, now: new Date('2026-11-15T12:00:00Z') })

    const rows = await getTestDb()
      .select({ month: monthlyMetrics.month, scope: monthlyMetrics.scope, scopeId: monthlyMetrics.scopeId, value: monthlyMetrics.value })
      .from(monthlyMetrics)
      .where(eq(monthlyMetrics.metric, EMonthlyMetric.SOCIAL_HOUSING_CLICK))
      .orderBy(monthlyMetrics.month, monthlyMetrics.scopeId)
    expect(rows).toEqual([
      { month: '2026-10', scope: 'department', scopeId: aube.id, value: 1 },
      { month: '2026-11', scope: 'department', scopeId: 0, value: 1 },
      { month: '2026-11', scope: 'department', scopeId: aube.id, value: 2 },
    ])
  })

  it('conserve le relevé quand les événements sont purgés', async () => {
    const academy = await createAcademy()
    const aube = await createDepartment({ academyId: academy.id, name: 'Aube', code: '10' })
    await createTrackingEvent({ type: CLICK, departmentId: aube.id, createdAt: new Date('2026-11-02T10:00:00Z') })
    const now = new Date('2026-11-15T12:00:00Z')
    await captureMonthlyMetrics({ now })
    await getTestDb().delete(trackingEvents)
    await captureMonthlyMetrics({ now })

    expect((await getSocialHousingClicks({ from: '2026-11', to: '2026-11' })).total).toBe(1)
  })
})

const seedClicks = (month: string, scopeId: number, value: number) =>
  getTestDb().insert(monthlyMetrics).values({ month, metric: EMonthlyMetric.SOCIAL_HOUSING_CLICK, scope: 'department', scopeId, value })

describe('getSocialHousingClicks', () => {
  it('ventile le relevé par mois et par département, trié par code', async () => {
    const academy = await createAcademy()
    const garonne = await createDepartment({ academyId: academy.id, name: 'Haute-Garonne', code: '31' })
    const aube = await createDepartment({ academyId: academy.id, name: 'Aube', code: '10' })
    const corse = await createDepartment({ academyId: academy.id, name: 'Corse-du-Sud', code: '2A' })
    await seedClicks('2026-11', aube.id, 2)
    await seedClicks('2026-12', garonne.id, 1)
    await seedClicks('2026-12', corse.id, 3)
    await seedClicks('2026-12', 0, 1)
    await seedClicks('2026-08', aube.id, 5)
    await getTestDb()
      .insert(monthlyMetrics)
      .values({ month: '2026-11', metric: EMonthlyMetric.SEARCH_CITY, scope: 'city', scopeId: aube.id, value: 99 })

    const result = await getSocialHousingClicks(range)

    expect(result.months).toEqual(['2026-10', '2026-11', '2026-12'])
    expect(result.totals).toEqual([0, 2, 5])
    expect(result.total).toBe(7)
    expect(result.rows).toEqual([
      { departmentCode: '10', departmentName: 'Aube', values: [0, 2, 0], total: 2 },
      { departmentCode: '2A', departmentName: 'Corse-du-Sud', values: [0, 0, 3], total: 3 },
      { departmentCode: '31', departmentName: 'Haute-Garonne', values: [0, 0, 1], total: 1 },
      { departmentCode: null, departmentName: null, values: [0, 0, 1], total: 1 },
    ])
    expect(result.trackedSince).toBe('2026-08')
  })

  it('renvoie des lignes vides et trackedSince nul sans aucun relevé', async () => {
    expect(await getSocialHousingClicks(range)).toEqual({
      months: ['2026-10', '2026-11', '2026-12'],
      totals: [0, 0, 0],
      total: 0,
      rows: [],
      trackedSince: null,
    })
  })
})

describe('admin.metrics.socialHousing*', () => {
  it('expose le périmètre et les clics aux admins', async () => {
    expect(await adminCaller.admin.metrics.socialHousingScope()).toMatchObject({ residences: 0 })
    expect((await adminCaller.admin.metrics.socialHousingClicks({ range })).months).toHaveLength(3)
  })

  it('refuse un non-admin', async () => {
    const denied = { code: expect.stringMatching(/FORBIDDEN|UNAUTHORIZED|NOT_FOUND/) }
    await expect(ownerCaller.admin.metrics.socialHousingScope()).rejects.toMatchObject(denied)
    await expect(ownerCaller.admin.metrics.socialHousingClicks({ range })).rejects.toMatchObject(denied)
  })
})
