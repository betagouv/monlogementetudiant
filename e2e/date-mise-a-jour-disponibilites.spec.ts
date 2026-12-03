import type { Page } from '@playwright/test'
import { backdateAvailability, createBailleur, createResidence, expect, test } from './fixtures'

// Parcours : date « Mis à jour le » vue par l'étudiant, celle des disponibilités, à défaut celle de la résidence.

const ficheUrl = (slug: string) => `/trouver-un-logement-etudiant/ville/clermont-ferrand/${slug}`

const AVAILABILITY_UPDATE = new Date('2026-09-29T12:00:00Z')
const RESIDENCE_UPDATE = new Date('2026-11-16T12:00:00Z')

const sidebar = (page: Page, title: string) => page.getByRole('heading', { name: title, exact: true }).locator('xpath=..')

const searchCard = (page: Page, name: string) => page.locator('.fr-card').filter({ has: page.getByRole('link', { name }) })

test.describe('Date de mise à jour des disponibilités', () => {
  test('la fiche affiche la date des disponibilités plutôt que la dernière modification de la résidence', async ({ page }) => {
    const { owner } = await createBailleur()
    const residence = await createResidence({ ownerId: owner.id, updatedAt: RESIDENCE_UPDATE })
    await backdateAvailability(residence.id, AVAILABILITY_UPDATE)

    await page.goto(ficheUrl(residence.slug))

    const card = sidebar(page, '4 logements disponibles')
    await expect(card.getByText('Mis à jour le 29 septembre 2026')).toBeVisible()
    await expect(card.getByText('Mis à jour le 16 novembre 2026')).toHaveCount(0)
  })

  test('la fiche retombe sur la date de la résidence quand les disponibilités ne sont pas datées', async ({ page }) => {
    const { owner } = await createBailleur()
    const residence = await createResidence({ ownerId: owner.id, updatedAt: RESIDENCE_UPDATE })

    await page.goto(ficheUrl(residence.slug))

    await expect(sidebar(page, '4 logements disponibles').getByText('Mis à jour le 16 novembre 2026')).toBeVisible()
  })

  test('la carte de la recherche affiche la date des disponibilités', async ({ page }) => {
    const { owner } = await createBailleur()
    const residence = await createResidence({ ownerId: owner.id, updatedAt: RESIDENCE_UPDATE })
    await backdateAvailability(residence.id, AVAILABILITY_UPDATE)

    // Filtre sur le bailleur du test : la ville contient aussi les résidences des autres tests.
    await page.goto(`/trouver-un-logement-etudiant/ville/clermont-ferrand?gestionnaire=${owner.slug}`)

    const card = searchCard(page, residence.name)
    await expect(card.getByText('Mise à jour le 29/09/2026')).toBeVisible()
    await expect(card.getByText('Mise à jour le 16/11/2026')).toHaveCount(0)
  })
})
