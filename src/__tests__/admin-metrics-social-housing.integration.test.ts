import { describe, expect, it } from 'vitest'
import { getSocialHousingClicks, getSocialHousingScope } from '~/server/admin-metrics/social-housing'
import { createAcademy, createAccommodation, createDepartment, createOwner, createTrackingEvent } from './fixtures/factories'
import { adminCaller, ownerCaller } from './helpers/test-caller'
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

describe('getSocialHousingClicks', () => {
  it('ventile les clics par mois de Paris et par département', async () => {
    const academy = await createAcademy()
    const aube = await createDepartment({ academyId: academy.id, name: 'Aube', code: '10' })
    const garonne = await createDepartment({ academyId: academy.id, name: 'Haute-Garonne', code: '31' })
    await createTrackingEvent({ type: CLICK, departmentId: aube.id, createdAt: new Date('2026-10-31T23:30:00Z') })
    await createTrackingEvent({ type: CLICK, departmentId: aube.id, createdAt: new Date('2026-11-02T10:00:00Z') })
    await createTrackingEvent({ type: CLICK, departmentId: garonne.id, createdAt: new Date('2026-12-05T10:00:00Z') })
    await createTrackingEvent({ type: CLICK, createdAt: new Date('2026-12-06T10:00:00Z') })
    await createTrackingEvent({ type: CLICK, departmentId: aube.id, createdAt: new Date('2026-08-01T10:00:00Z') })
    await createTrackingEvent({ type: 'accommodation.consult_offer', departmentId: aube.id, createdAt: new Date('2026-11-03T10:00:00Z') })

    const result = await getSocialHousingClicks(range)

    expect(result.months).toEqual(['2026-10', '2026-11', '2026-12'])
    expect(result.totals).toEqual([0, 2, 2])
    expect(result.total).toBe(4)
    expect(result.rows).toEqual([
      { departmentCode: '10', departmentName: 'Aube', values: [0, 2, 0], total: 2 },
      { departmentCode: '31', departmentName: 'Haute-Garonne', values: [0, 0, 1], total: 1 },
      { departmentCode: null, departmentName: null, values: [0, 0, 1], total: 1 },
    ])
    expect(result.trackedSince).toBe('2026-08-01T10:00:00.000Z')
  })

  it('renvoie des lignes vides et trackedSince nul sans aucun clic', async () => {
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
