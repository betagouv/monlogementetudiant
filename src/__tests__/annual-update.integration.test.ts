import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { EResidenceType } from '../enums/residence-type'
import { ETargetAudience } from '../enums/target-audience'
import type { TypologyType } from '../schemas/accommodations/typology'
import { getOwnerAnnualUpdateResidences, summarizeAnnualUpdate } from '../server/annual-update/service'
import { getAccommodationScope } from '../server/bailleur/accommodation-scope'
import { accommodations } from '../server/db/schema/accommodations'
import { annualRentConfirmations, keyInfoSnapshots } from '../server/db/schema/annual-update'
import { updateSurveySetting } from '../server/surveys/settings'
import { createOwner, createUser } from './fixtures/factories'
import { adminCaller, ownerCaller } from './helpers/test-caller'
import { getTestDb } from './helpers/test-db'
import './helpers/setup-integration'

const typology = (type: TypologyType, over: Partial<{ superficieMin: number | null; nbAvailable: number }> = {}) => ({
  type,
  priceMin: 400,
  priceMax: 600,
  superficieMin: 15,
  superficieMax: 25,
  colocation: false,
  nbTotal: 10,
  nbAvailable: 5,
  ...over,
})

let ownerId: number
let slug: string

const confirmations = () => getTestDb().select().from(annualRentConfirmations)

beforeEach(async () => {
  await createUser({ id: 'test-admin-id', name: 'Admin', email: 'admin@test.com', role: 'admin' })
  await createUser({ id: 'test-owner-id', name: 'Bailleur', email: 'owner@test.com', role: 'owner' })
  ownerId = (await createOwner({ name: 'Bailleur A', slug: 'bailleur-a', userId: 'test-owner-id' })).id
  ;({ slug } = await ownerCaller.bailleur.create({
    name: 'Résidence Alpha',
    addresses: [{ address: '1 rue de la Paix', city: 'Paris', postalCode: '75001' }],
    externalUrl: 'https://example.com',
    published: true,
    typologies: [typology('t1')],
  }))
  await updateSurveySetting('annual_update', { enabled: true }, 'test-admin-id')
})

describe('confirmation des loyers', () => {
  it('confirme les loyers à l’enregistrement de la fiche pendant la campagne', async () => {
    await ownerCaller.bailleur.update({ slug, typologies: [typology('t1')] })
    expect(await confirmations()).toMatchObject([{ year: 2027, confirmedByUserId: 'test-owner-id' }])
  })

  it('ne confirme rien quand la campagne est désactivée', async () => {
    await updateSurveySetting('annual_update', { enabled: false }, 'test-admin-id')
    await ownerCaller.bailleur.update({ slug, typologies: [typology('t1')] })
    expect(await confirmations()).toHaveLength(0)
  })

  it('ne confond pas la mise à jour des disponibilités avec celle des loyers', async () => {
    await ownerCaller.bailleur.updateAvailability({ slug, availability: [{ type: 't1', nbAvailable: 2 }] })
    expect(await confirmations()).toHaveLength(0)
  })
})

describe('infos clés', () => {
  it('liste les infos clés manquantes puis passe la fiche à jour une fois complétée', async () => {
    const scope = await getAccommodationScope('test-owner-id')
    const [before] = await getOwnerAnnualUpdateResidences(ownerId, scope)
    expect(before?.missingKeyInfo).toEqual(['residenceType', 'targetAudience', 'photos'])

    await getTestDb()
      .update(accommodations)
      .set({ imagesUrls: ['https://example.com/a.jpg'] })
      .where(eq(accommodations.slug, slug))
    await ownerCaller.bailleur.update({
      slug,
      residenceType: EResidenceType.UNIVERSITAIRE_CONVENTIONNEE,
      targetAudience: ETargetAudience.ETUDIANTS,
      nbAccessibleApartments: 0,
      socialHousingRequired: false,
      scholarshipHoldersPriority: true,
      typologies: [typology('t1')],
    })

    const residences = await getOwnerAnnualUpdateResidences(ownerId, scope)
    expect(residences[0]?.missingKeyInfo).toEqual([])
    expect(summarizeAnnualUpdate(residences)).toEqual({ total: 1, rentsConfirmed: 1, keyInfoIncomplete: 0, upToDate: 1 })
  })

  it('exige les surfaces de chaque typologie', async () => {
    await ownerCaller.bailleur.update({ slug, typologies: [typology('t1'), typology('t2', { superficieMin: null })] })
    const [residence] = await getOwnerAnnualUpdateResidences(ownerId, await getAccommodationScope('test-owner-id'))
    expect(residence?.missingKeyInfo).toContain('surfaces')
  })
})

describe('admin', () => {
  it('fige un relevé à l’activation de la campagne, pas à chaque mise à jour', async () => {
    await updateSurveySetting('annual_update', { enabled: false }, 'test-admin-id')
    await adminCaller.admin.surveySettings.update({ survey: 'annual_update', enabled: true })
    await adminCaller.admin.surveySettings.update({ survey: 'annual_update', endDate: '2027-01-31' })
    await adminCaller.admin.surveySettings.update({ survey: 'annual_update', enabled: true })
    const snapshots = await getTestDb().select().from(keyInfoSnapshots)
    expect(snapshots).toMatchObject([{ trigger: 'activation', residencesTotal: 1, apartmentsTotal: 10, rentsConfirmedResidences: 0 }])
  })

  it('mesure la part des résidences et des logements aux loyers mis à jour', async () => {
    await ownerCaller.bailleur.update({ slug, typologies: [typology('t1')] })
    await adminCaller.admin.annualUpdate.takeSnapshot()
    expect(await adminCaller.admin.annualUpdate.stats()).toMatchObject({
      residencesTotal: 1,
      apartmentsTotal: 10,
      rentsConfirmedResidences: 1,
      rentsConfirmedApartments: 10,
    })
    expect(await adminCaller.admin.annualUpdate.snapshots()).toMatchObject([{ trigger: 'manual', rentsConfirmedApartments: 10 }])
  })

  it('refuse un non-admin', async () => {
    await expect(ownerCaller.admin.annualUpdate.takeSnapshot()).rejects.toThrow()
  })
})
