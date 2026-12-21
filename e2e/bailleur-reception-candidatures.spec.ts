import type { Page } from '@playwright/test'
import { EOwnerContactMode } from '../src/enums/owner-contact-mode'
import { contactRequests } from '../src/server/db/schema'
import { createBailleur, createResidence, expect, gotoHydrated, signIn, test, uniqueId } from './fixtures'

// Parcours : la publication, la liste de réception de l'administrateur et la pause restent indépendantes,
// et l'espace gestionnaire affiche ce que voit l'étudiant.

const ficheUrl = (slug: string) => `/trouver-un-logement-etudiant/ville/clermont-ferrand/${slug}`

const publicationSegment = (page: Page, name: string) => page.locator('label').filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) })

test.describe('Réception des candidatures', () => {
  test('la republication rend le bouton à l’étudiant et l’interrupteur reste juste', async ({ page, browser }) => {
    test.slow()
    const { user, owner } = await createBailleur({ contactMode: EOwnerContactMode.CONTACTS })
    const residence = await createResidence({ ownerId: owner.id })
    const visitor = await browser.newPage()
    const contactButton = visitor.getByRole('button', { name: 'Être recontacté' })

    await visitor.goto(ficheUrl(residence.slug))
    await expect(contactButton).toBeVisible()

    await signIn(page, user.email)
    await gotoHydrated(page, `/bailleur/residences/${residence.slug}`)
    const unpublished = page.waitForResponse((r) => r.url().includes('bailleur.update') && r.ok())
    await publicationSegment(page, 'Dépubliée').click()
    await unpublished

    await gotoHydrated(page, `/bailleur/contacts/${residence.slug}`)
    await expect(page.getByText('Réception coupée : la résidence est dépubliée.')).toBeVisible()
    await expect(page.getByLabel('Recevoir des candidatures')).toHaveCount(0)

    await gotoHydrated(page, `/bailleur/residences/${residence.slug}`)
    const republished = page.waitForResponse((r) => r.url().includes('bailleur.update') && r.ok())
    await publicationSegment(page, 'Publiée').click()
    await republished

    await visitor.goto(ficheUrl(residence.slug))
    await expect(contactButton).toBeVisible()

    await gotoHydrated(page, `/bailleur/contacts/${residence.slug}`)
    await expect(page.getByLabel('Recevoir des candidatures')).toBeChecked()
    await visitor.close()
  })

  test('une résidence exclue par l’administrateur n’affiche ni bouton ni interrupteur actif', async ({ page, browser, db }) => {
    const { user, owner } = await createBailleur({ contactMode: EOwnerContactMode.CONTACTS })
    const residence = await createResidence({ ownerId: owner.id, acceptsApplications: false })
    await db.insert(contactRequests).values({
      accommodationId: residence.id,
      firstname: 'Lou',
      lastname: 'Durand',
      email: `e2e-contact-${uniqueId()}@e2e.test`,
      confirmedAt: new Date(),
    })

    const visitor = await browser.newPage()
    await gotoHydrated(visitor, ficheUrl(residence.slug))
    await expect(visitor.getByRole('heading', { name: residence.name, exact: true })).toBeVisible()
    await expect(visitor.getByRole('button', { name: 'Être recontacté' })).toHaveCount(0)
    await visitor.close()

    await signIn(page, user.email)
    await gotoHydrated(page, '/bailleur/contacts')
    await expect(page.getByRole('button', { name: new RegExp(residence.name) }).getByText('Ne reçoit pas de candidatures')).toBeVisible()

    await gotoHydrated(page, `/bailleur/contacts/${residence.slug}`)
    await expect(page.getByText(/Cette résidence ne reçoit pas de candidatures/)).toBeVisible()
    await expect(page.getByLabel('Recevoir des candidatures')).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Paramètres de réception' })).toHaveAttribute('href', '/bailleur/contacts/parametres')
  })

  test('une pause du gestionnaire désactive l’interrupteur et retire le bouton', async ({ page, browser }) => {
    const { user, owner } = await createBailleur({ contactMode: EOwnerContactMode.CONTACTS })
    const residence = await createResidence({
      ownerId: owner.id,
      applicationsSuspendedAt: new Date(),
      applicationsSuspensionReason: 'manual',
    })

    const visitor = await browser.newPage()
    await gotoHydrated(visitor, ficheUrl(residence.slug))
    await expect(visitor.getByRole('heading', { name: residence.name, exact: true })).toBeVisible()
    await expect(visitor.getByRole('button', { name: 'Être recontacté' })).toHaveCount(0)
    await visitor.close()

    await signIn(page, user.email)
    await gotoHydrated(page, `/bailleur/contacts/${residence.slug}`)
    await expect(page.getByLabel('Recevoir des candidatures')).not.toBeChecked()
  })
})
