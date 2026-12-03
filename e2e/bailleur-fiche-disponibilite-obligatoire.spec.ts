import type { Page } from '@playwright/test'
import { eq } from 'drizzle-orm'
import { getTestDb } from '../src/__tests__/helpers/test-db'
import { EResidenceType } from '../src/enums/residence-type'
import { accommodationTypologies } from '../src/server/db/schema/accommodation-typologies'
import { ownerFeedback } from '../src/server/db/schema/owner-feedback'
import { createBailleur, createResidence, expect, gotoHydrated, signIn, test } from './fixtures'

// Parcours : dans la fiche d'une résidence, la disponibilité d'une typologie dont le total est renseigné ne peut pas rester vide,
// comme dans la mise à jour rapide des disponibilités.

const REQUIRED_MESSAGE = 'Veuillez renseigner le nombre de logements disponibles'

type Typology = NonNullable<Parameters<typeof createResidence>[1]>[number]

const typology = (type: Typology['type'], fields: Partial<Typology> = {}): Typology => ({
  type,
  priceMin: 430,
  priceMax: 510,
  superficieMin: 18,
  superficieMax: 24,
  nbTotal: 20,
  nbAvailable: 4,
  colocation: false,
  ...fields,
})

/** Le bandeau d'avis, fixé en bas d'écran, recouvre le bouton « Enregistrer » : avis déjà donné. */
async function createBailleurWithoutFeedbackBanner() {
  const bailleur = await createBailleur()
  await getTestDb().insert(ownerFeedback).values({ userId: bailleur.user.id, status: 'submitted' })
  return bailleur
}

/** Fiche complète : seul le champ testé peut bloquer l'enregistrement. */
async function openCompleteResidence(page: Page, typologies: Typology[] = [typology('t1')]) {
  const { user, owner } = await createBailleurWithoutFeedbackBanner()
  const residence = await createResidence(
    {
      ownerId: owner.id,
      residenceType: EResidenceType.RESIDENCE_ETUDIANTE,
      targetAudience: 'etudiants',
      address: '12 rue des Gras',
      postalCode: '63000',
    },
    typologies,
  )
  await signIn(page, user.email)
  await gotoHydrated(page, `/bailleur/residences/${residence.slug}`)
  return residence
}

const totalField = (page: Page) => page.getByRole('tabpanel').getByRole('spinbutton', { name: 'Nombre total de logements' })

const availableField = (page: Page) => page.getByRole('tabpanel').getByRole('spinbutton', { name: 'Logements disponibles' })

const save = (page: Page) => page.getByRole('button', { name: 'Enregistrer', exact: true }).click()

async function saveAndExpectSuccess(page: Page) {
  const saved = page.waitForResponse((r) => r.url().includes('bailleur.update') && r.ok())
  await save(page)
  await saved
  await expect(page.getByText('Résidence mise à jour avec succès')).toBeVisible()
}

test.describe('Disponibilité obligatoire dans la fiche résidence', () => {
  test('refuse d’effacer la disponibilité, sans rien enregistrer, puis enregistre une fois ressaisie', async ({ page, db }) => {
    const residence = await openCompleteResidence(page)
    const storedAvailability = async () =>
      (
        await db
          .select({ nbAvailable: accommodationTypologies.nbAvailable })
          .from(accommodationTypologies)
          .where(eq(accommodationTypologies.accommodationId, residence.id))
      ).map((row) => row.nbAvailable)

    await expect(availableField(page)).toHaveValue('4')
    await availableField(page).fill('')
    await save(page)

    await expect(page.getByText(REQUIRED_MESSAGE)).toBeVisible()
    await expect(page.getByText('Le formulaire contient des erreurs')).toBeVisible()
    expect(await storedAvailability()).toEqual([4])

    await availableField(page).fill('3')
    await saveAndExpectSuccess(page)

    await expect(page.getByText(REQUIRED_MESSAGE)).toBeHidden()
    expect(await storedAvailability()).toEqual([3])
    await page.reload()
    await expect(availableField(page)).toHaveValue('3')
  })

  test('exige de ressaisir la disponibilité d’une résidence vidée par la remise à zéro automatique', async ({ page }) => {
    await openCompleteResidence(page, [typology('t1', { nbAvailable: null })])

    await expect(availableField(page)).toHaveValue('')
    await save(page)
    await expect(page.getByText(REQUIRED_MESSAGE)).toBeVisible()

    await availableField(page).fill('0')
    await saveAndExpectSuccess(page)
    await page.reload()
    await expect(availableField(page)).toHaveValue('0')
  })

  test('signale l’onglet de la typologie à compléter, et seulement celui-là', async ({ page }) => {
    await openCompleteResidence(page, [typology('t1'), typology('t2', { nbTotal: 8, nbAvailable: 2 })])

    await page.getByRole('tab', { name: 'Logement T2' }).click()
    await availableField(page).fill('')
    await page.getByRole('tab', { name: 'Studio T1' }).click()
    await save(page)

    await expect(page.getByRole('tab', { name: 'Logement T2 ●' })).toBeVisible()
    await expect(page.getByRole('tab', { name: 'Studio T1', exact: true })).toBeVisible()
    await page.getByRole('tab', { name: 'Logement T2 ●' }).click()
    await expect(page.getByRole('tabpanel').getByText(REQUIRED_MESSAGE)).toBeVisible()
  })

  test('désactive la disponibilité tant que le nombre total n’est pas renseigné', async ({ page }) => {
    await openCompleteResidence(page, [typology('t1', { nbTotal: null, nbAvailable: null })])

    await expect(totalField(page)).toHaveValue('')
    await expect(availableField(page)).toBeDisabled()
    await saveAndExpectSuccess(page)
    await expect(page.getByText(REQUIRED_MESSAGE)).toBeHidden()

    await totalField(page).fill('12')
    await expect(availableField(page)).toBeEnabled()
    await save(page)
    await expect(page.getByText(REQUIRED_MESSAGE)).toBeVisible()
  })

  test('efface et désactive la disponibilité quand le nombre total est effacé', async ({ page, db }) => {
    const residence = await openCompleteResidence(page)

    await totalField(page).fill('')
    await expect(availableField(page)).toBeDisabled()
    await expect(availableField(page)).toHaveValue('')
    await saveAndExpectSuccess(page)

    const [stored] = await db
      .select({ nbTotal: accommodationTypologies.nbTotal, nbAvailable: accommodationTypologies.nbAvailable })
      .from(accommodationTypologies)
      .where(eq(accommodationTypologies.accommodationId, residence.id))
    expect(stored).toEqual({ nbTotal: null, nbAvailable: null })
  })

  test('conserve une disponibilité importée sans nombre total, champ désactivé', async ({ page, db }) => {
    const residence = await openCompleteResidence(page, [typology('t1', { nbTotal: null, nbAvailable: 3 })])

    await expect(availableField(page)).toBeDisabled()
    await expect(availableField(page)).toHaveValue('3')
    await saveAndExpectSuccess(page)

    const [stored] = await db
      .select({ nbAvailable: accommodationTypologies.nbAvailable })
      .from(accommodationTypologies)
      .where(eq(accommodationTypologies.accommodationId, residence.id))
    expect(stored.nbAvailable).toBe(3)
  })

  test('signale la disponibilité manquante en même temps que les autres champs à corriger', async ({ page }) => {
    const { user, owner } = await createBailleurWithoutFeedbackBanner()
    const residence = await createResidence({ ownerId: owner.id })
    await signIn(page, user.email)
    await gotoHydrated(page, `/bailleur/residences/${residence.slug}`)

    await availableField(page).fill('')
    await save(page)

    await expect(page.getByText('Le type de la résidence est requis')).toBeVisible()
    await expect(page.getByText(REQUIRED_MESSAGE)).toBeVisible()
  })

  test('laisse dépublier une résidence vidée par la remise à zéro automatique', async ({ page }) => {
    await openCompleteResidence(page, [typology('t1', { nbAvailable: null })])

    const unpublished = page.waitForResponse((r) => r.url().includes('bailleur.update') && r.ok())
    // Le segment DSFR recouvre son input : on coche le radio sans contrôle de visibilité.
    await page.getByRole('radio', { name: 'Dépubliée', exact: true }).check({ force: true })
    await unpublished

    await expect(page.getByRole('radio', { name: 'Dépubliée', exact: true })).toBeChecked()
    await expect(page.getByText(REQUIRED_MESSAGE)).toBeHidden()
  })
})
