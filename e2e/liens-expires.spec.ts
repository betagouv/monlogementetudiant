import { createHmac } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { getTestDb } from '../src/__tests__/helpers/test-db'
import { EOwnerContactMode } from '../src/enums/owner-contact-mode'
import { contactRequests } from '../src/server/db/schema'
import { createBailleur, createResidence, expect, test, uniqueId, waitForEmail } from './fixtures'

// Parcours : un lien reçu par e-mail ne marche plus (expiré, ou signé avant la séparation des clés) ;
// la page propose d'en recevoir un neuf, qui fonctionne.

/** Jeton signé comme avant la séparation des clés, avec `AUTH_SECRET` brut : refusé désormais. */
const legacySigned = (payload: object, prefix = '') => {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url')
  const signature = createHmac('sha256', process.env.AUTH_SECRET as string)
    .update(`${prefix}${encoded}`)
    .digest('base64url')
  return `${encoded}.${signature}`
}

test.describe('Liens expirés ou devenus invalides', () => {
  test('le gestionnaire reçoit un nouveau lien « Rien n’a changé » qui confirme ses disponibilités', async ({ page }) => {
    const { user, owner } = await createBailleur()
    const residence = await createResidence({ ownerId: owner.id })
    const iat = Date.now()
    const oldLink = legacySigned(
      { purpose: 'availability-confirm', userId: user.id, ownerId: owner.id, onlyWarned: false, iat, exp: iat + 35 * 86_400_000 },
      'availability-confirm:',
    )

    await page.goto(`/api/disponibilites/confirmer?jeton=${encodeURIComponent(oldLink)}`)
    await expect(page.getByText('Ce lien n’est plus valide')).toBeVisible()

    const since = Date.now()
    await page.getByRole('button', { name: 'Recevoir un nouveau lien' }).click()
    await expect(page.getByText(/un nouveau lien vient de vous être envoyé/)).toBeVisible()

    const sent = await waitForEmail(user.email, since)
    await page.goto(sent.params.CONFIRM_LINK)
    await expect(page.getByText(residence.name)).toBeVisible()
    await page.getByRole('button', { name: 'Rien n’a changé' }).click()
    await expect(page.getByText(/Disponibilités confirmées pour 1 résidence/)).toBeVisible()
  })

  test('le visiteur reçoit un nouveau lien de confirmation qui transmet sa demande', async ({ page }) => {
    const { owner } = await createBailleur({ contactMode: EOwnerContactMode.CONTACTS })
    const residence = await createResidence({ ownerId: owner.id })
    const email = `e2e-visiteur-${uniqueId()}@e2e.test`
    const [request] = await getTestDb()
      .insert(contactRequests)
      .values({
        accommodationId: residence.id,
        email,
        firstname: 'Lou',
        lastname: 'Durand',
        birthdate: '2006-05-20',
        scholarshipStatus: 'no',
      })
      .returning({ id: contactRequests.id })
    const oldLink = legacySigned({ id: request!.id, purpose: 'confirm', exp: Date.now() + 7 * 86_400_000 })

    await page.goto(`/api/contacts/confirmer?token=${encodeURIComponent(oldLink)}`)
    await expect(page).toHaveURL(/\/demande-de-contact\/lien-invalide/)
    await expect(page.getByText('Ce lien de confirmation n’est plus valide')).toBeVisible()

    const since = Date.now()
    await page.getByRole('button', { name: 'Recevoir un nouveau lien de confirmation' }).click()
    await expect(page.getByText(/Un nouveau lien de confirmation vient d’être envoyé/)).toBeVisible()

    const sent = await waitForEmail(email, since)
    await page.goto(sent.params.CONFIRMATION_LINK)
    await expect(page).toHaveURL(/\/s-inscrire\?claim=/)
    const [confirmed] = await getTestDb().select().from(contactRequests).where(eq(contactRequests.id, request!.id))
    expect(confirmed?.confirmedAt).not.toBeNull()
  })
})
