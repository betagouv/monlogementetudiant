import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { EMPTY_PLACEMENT_OWNER_ANSWER } from '~/schemas/placement-survey'
import { getAccommodationScope } from '~/server/bailleur/accommodation-scope'
import { isPlacementSurveyPendingForUser } from '~/server/placement-survey/service'
import { updateSurveySetting } from '~/server/surveys/settings'
import { user } from '../server/db/schema/auth'
import { placementSurveyAnswers, placementSurveyOwners } from '../server/db/schema/placement-survey'
import { createAccommodation, createExternalSource, createOwner, createUser } from './fixtures/factories'
import { getTestDb } from './helpers/test-db'
import './helpers/setup-integration'
import { adminCaller, ownerCaller } from './helpers/test-caller'

const row = (accommodationId: number, patch: Partial<{ allocatedCount: number; mleCount: number; notTracked: boolean }> = {}) => ({
  accommodationId,
  allocatedCount: null,
  mleCount: null,
  notTracked: false,
  ...patch,
})

let ownerId: number
let res1: { id: number }
let res2: { id: number }
let otherOwnerRes: { id: number }

beforeEach(async () => {
  const db = getTestDb()
  await createUser({ id: 'test-admin-id', name: 'Admin', email: 'admin@test.com', role: 'admin' })
  await createUser({ id: 'test-owner-id', name: 'Bailleur', email: 'owner@test.com', role: 'owner' })
  const owner = await createOwner({ name: 'Bailleur A', slug: 'bailleur-a', userId: 'test-owner-id' })
  const otherOwner = await createOwner({ name: 'Bailleur B', slug: 'bailleur-b' })
  ownerId = owner.id
  await db.update(user).set({ bailleurRole: 'administrator', ownerId }).where(eq(user.id, 'test-owner-id'))

  res1 = await createAccommodation({ slug: 'res-1', name: 'Résidence Alpha', ownerId })
  res2 = await createAccommodation({ slug: 'res-2', name: 'Résidence Beta', ownerId })
  const crous = await createAccommodation({ slug: 'res-crous', name: 'Crous', ownerId })
  await createExternalSource({ accommodationId: crous.id, source: 'crous', sourceId: 'c-1' })
  otherOwnerRes = await createAccommodation({ slug: 'res-b', name: 'Autre', ownerId: otherOwner.id })

  await updateSurveySetting('placement', { enabled: true, endDate: '2027-03-05' }, 'test-admin-id')
})

describe('admin.surveySettings', () => {
  it('bascule chaque enquête indépendamment et conserve la date de fin', async () => {
    await adminCaller.admin.surveySettings.update({ survey: 'placement', enabled: false })
    await adminCaller.admin.surveySettings.update({ survey: 'scholarship', enabled: true })
    expect(await adminCaller.admin.surveySettings.list()).toEqual([
      { survey: 'scholarship', enabled: true, endDate: null },
      { survey: 'placement', enabled: false, endDate: '2027-03-05' },
      { survey: 'annual_update', enabled: false, endDate: null },
    ])
  })

  it('refuse un non-admin', async () => {
    await expect(ownerCaller.admin.surveySettings.update({ survey: 'placement', enabled: true })).rejects.toThrow()
  })
})

describe('placementSurvey', () => {
  it('liste les résidences éligibles avec un formulaire bailleur vide', async () => {
    const form = await ownerCaller.placementSurvey.getForm({})
    expect(form.residences.map((r) => r.name)).toEqual(['Résidence Alpha', 'Résidence Beta'])
    expect(form.owner).toEqual(EMPTY_PLACEMENT_OWNER_ANSWER)
    expect(form.ownerCompleted).toBe(false)
  })

  it('est inaccessible quand l’enquête est désactivée', async () => {
    await updateSurveySetting('placement', { enabled: false }, 'test-admin-id')
    await expect(ownerCaller.placementSurvey.getForm({})).rejects.toThrow('L’enquête est terminée')
  })

  it('refuse une résidence d’un autre bailleur', async () => {
    await expect(ownerCaller.placementSurvey.save({ answers: [row(otherOwnerRes.id, { mleCount: 1 })], owner: null })).rejects.toThrow()
  })

  it('refuse plus de logements MLE que de logements attribués', async () => {
    await expect(
      ownerCaller.placementSurvey.save({ answers: [row(res1.id, { allocatedCount: 2, mleCount: 5 })], owner: null }),
    ).rejects.toThrow()
  })

  it('signale les résidences manquantes tant que le détail est partiel', async () => {
    const result = await ownerCaller.placementSurvey.submit({
      answers: [row(res1.id, { allocatedCount: 120 }), row(res2.id, { mleCount: 9 })],
      owner: null,
    })
    expect(result).toEqual({ missing: [{ id: res1.id, name: 'Résidence Alpha' }], ownerCompleted: false })
    expect(await getTestDb().select().from(placementSurveyAnswers)).toHaveLength(2)
  })

  it('complète l’enquête quand chaque résidence est renseignée ou non suivie', async () => {
    const result = await ownerCaller.placementSurvey.submit({
      answers: [row(res1.id, { allocatedCount: 60, mleCount: 7 }), row(res2.id, { notTracked: true })],
      owner: null,
    })
    expect(result).toEqual({ missing: [], ownerCompleted: true })
    expect(await isPlacementSurveyPendingForUser(ownerId, await getAccommodationScope('test-owner-id'))).toBe(false)
  })

  it('complète l’enquête avec la seule estimation globale et conserve le commentaire', async () => {
    const result = await ownerCaller.placementSurvey.submit({
      answers: [],
      owner: { ...EMPTY_PLACEMENT_OWNER_ANSWER, globalAllocatedCount: 300, globalMleRate: 8, comment: '  Estimation  ' },
    })
    expect(result).toEqual({ missing: [], ownerCompleted: true })
    const [saved] = await getTestDb().select().from(placementSurveyOwners)
    expect(saved).toMatchObject({ globalMleRate: 8, comment: 'Estimation', completedByUserId: 'test-owner-id' })
  })

  it('complète l’enquête quand le bailleur ne connaît pas la provenance des étudiants', async () => {
    const result = await ownerCaller.placementSurvey.submit({
      answers: [],
      owner: { ...EMPTY_PLACEMENT_OWNER_ANSWER, sourceUnknown: true },
    })
    expect(result.ownerCompleted).toBe(true)
  })

  it('efface une résidence vidée', async () => {
    await ownerCaller.placementSurvey.save({ answers: [row(res1.id, { mleCount: 3 })], owner: null })
    await ownerCaller.placementSurvey.save({ answers: [row(res1.id)], owner: null })
    expect(await getTestDb().select().from(placementSurveyAnswers)).toHaveLength(0)
  })
})

describe('admin.placementSurvey', () => {
  it('agrège réponses et estimation globale par résidence', async () => {
    await ownerCaller.placementSurvey.submit({
      answers: [row(res1.id, { allocatedCount: 60, mleCount: 7 })],
      owner: { ...EMPTY_PLACEMENT_OWNER_ANSWER, globalMleCount: 10 },
    })
    const { rows, total } = await adminCaller.admin.placementSurvey.list({ status: 'answered', page: 1 })
    expect(total).toBe(1)
    expect(rows[0]).toMatchObject({ accommodationName: 'Résidence Alpha', allocatedCount: 60, mleCount: 7, ownerGlobalMleCount: 10 })
    expect(await adminCaller.admin.placementSurvey.stats()).toEqual({
      ownersCompleted: 1,
      ownersTotal: 2,
      residencesFilled: 1,
      residencesTotal: 3,
    })
  })
})
