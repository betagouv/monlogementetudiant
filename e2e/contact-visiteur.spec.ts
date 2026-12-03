import { randomInt } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { getTestDb } from '../src/__tests__/helpers/test-db'
import { EOwnerContactMode } from '../src/enums/owner-contact-mode'
import { contactRequests } from '../src/server/db/schema'
import { createBailleur, createResidence, expect, gotoHydrated, test, uniqueId, waitForEmail } from './fixtures'

// Parcours : un visiteur sans compte laisse ses coordonnées, confirme son adresse par e-mail, et
// seulement alors sa demande devient visible du gestionnaire.

const ficheUrl = (slug: string) => `/trouver-un-logement-etudiant/ville/clermont-ferrand/${slug}`

test.describe('Être recontacté sans compte', () => {
  test('envoie le lien de confirmation et transmet la demande une fois l’adresse confirmée', async ({ page }) => {
    const { owner } = await createBailleur({ contactMode: EOwnerContactMode.CONTACTS })
    const residence = await createResidence({ ownerId: owner.id })
    const email = `e2e-visiteur-${uniqueId()}@e2e.test`
    // Les demandes de contact sont plafonnées par IP : une IP par test.
    await page.setExtraHTTPHeaders({ 'x-forwarded-for': `10.1.${randomInt(256)}.${randomInt(256)}` })

    await gotoHydrated(page, ficheUrl(residence.slug))
    await page.getByRole('button', { name: 'Être recontacté' }).click()

    const modal = page.getByRole('dialog', { name: 'Être recontacté' })
    await modal.getByLabel('Prénom').fill('Lou')
    await modal.getByRole('textbox', { name: /^Nom/ }).fill('Durand')
    await modal.getByLabel('E-mail').fill(email)
    await modal.getByLabel('Téléphone').fill('0612345678')
    await modal.getByLabel(/Date de naissance/).fill('2006-05-20')
    await modal
      .getByRole('group', { name: /Êtes-vous boursier/ })
      .getByText('Non')
      .click()
    await modal
      .getByRole('group', { name: /Êtes-vous alternant/ })
      .getByText('Non')
      .click()
    await modal.getByLabel(/Établissement d'études à la rentrée/).fill('Université Clermont Auvergne')
    await modal.getByLabel(/Année d'études à la rentrée/).selectOption({ label: '1re année (Bac+1)' })
    await modal.getByText(/J’accepte de partager ces informations/).click()

    const since = Date.now()
    await modal.getByRole('button', { name: 'Partager mes coordonnées' }).click()
    await expect(page.getByText(/Vérifiez votre boîte mail/)).toBeVisible()

    const [pending] = await getTestDb().select().from(contactRequests).where(eq(contactRequests.email, email))
    expect(pending?.confirmedAt).toBeNull()

    const sent = await waitForEmail(email, since)
    await page.goto(sent.params.CONFIRMATION_LINK)

    // Après confirmation : inscription préremplie, et demande visible du gestionnaire.
    await expect(page).toHaveURL(/\/s-inscrire\?claim=/)
    const [confirmed] = await getTestDb().select().from(contactRequests).where(eq(contactRequests.email, email))
    expect(confirmed?.confirmedAt).not.toBeNull()
  })
})
