import { eq } from 'drizzle-orm'
import { getTestDb } from '../src/__tests__/helpers/test-db'
import { EContactStatus } from '../src/enums/contact-status'
import { EOwnerContactMode } from '../src/enums/owner-contact-mode'
import { createClaimToken } from '../src/server/contacts/claim-token'
import { contactRequests } from '../src/server/db/schema'
import { createBailleur, createResidence, expect, gotoHydrated, test, uniqueId } from './fixtures'

// Parcours : l'étudiant contacté ouvre le lien reçu par e-mail et indique s'il a obtenu un logement.

const surveyUrl = (token: string) => `/demande-de-contact/logement-obtenu?jeton=${encodeURIComponent(token)}`

const createContactedRequest = async () => {
  const { owner } = await createBailleur({ contactMode: EOwnerContactMode.CONTACTS })
  const residence = await createResidence({ ownerId: owner.id })
  const [request] = await getTestDb()
    .insert(contactRequests)
    .values({
      accommodationId: residence.id,
      email: `e2e-enquete-${uniqueId()}@e2e.test`,
      status: EContactStatus.CONTACTE,
      confirmedAt: new Date(),
      contactedAt: new Date(),
      outcomeSurveySentAt: new Date(),
    })
    .returning()
  return { request, residence }
}

const answerOf = async (id: string) => {
  const [row] = await getTestDb()
    .select({ answer: contactRequests.studentHousingObtained, status: contactRequests.status })
    .from(contactRequests)
    .where(eq(contactRequests.id, id))
  return row
}

test.describe('Enquête d’attribution', () => {
  test('enregistre la réponse de l’étudiant et le laisse la modifier', async ({ page }) => {
    const { request, residence } = await createContactedRequest()

    await gotoHydrated(page, surveyUrl(createClaimToken(request.id, 'outcome')))
    await expect(page.getByRole('heading', { level: 1, name: 'Avez-vous obtenu un logement dans cette résidence ?' })).toBeVisible()
    await expect(page.getByText(residence.name)).toBeVisible()
    expect(await answerOf(request.id)).toEqual({ answer: null, status: EContactStatus.CONTACTE })

    await page.getByRole('button', { name: 'Oui, j’ai obtenu un logement' }).click()
    await expect(page.getByText('Vous avez indiqué avoir obtenu un logement dans cette résidence.')).toBeVisible()
    await expect(page.getByRole('heading', { level: 2, name: 'Merci, votre réponse a bien été enregistrée' })).toBeVisible()
    await expect(page.getByRole('status')).toBeFocused()
    expect(await answerOf(request.id)).toEqual({ answer: true, status: EContactStatus.CONTACTE })

    await page.getByRole('button', { name: 'Modifier ma réponse' }).click()
    await expect(page.getByRole('button', { name: 'Oui, j’ai obtenu un logement' })).toBeFocused()
    await page.getByRole('button', { name: 'Non, je n’ai pas obtenu de logement' }).click()
    await expect(page.getByText('Vous avez indiqué ne pas avoir obtenu de logement dans cette résidence.')).toBeVisible()
    expect(await answerOf(request.id)).toEqual({ answer: false, status: EContactStatus.CONTACTE })

    await page.reload()
    await expect(page.getByText('Vous avez indiqué ne pas avoir obtenu de logement dans cette résidence.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Modifier ma réponse' })).toBeVisible()
  })

  test('refuse un lien altéré sans rien enregistrer', async ({ page }) => {
    const { request } = await createContactedRequest()

    await page.goto(surveyUrl(`${createClaimToken(request.id, 'outcome')}x`))

    await expect(page.getByText('Ce lien n’est plus valide')).toBeVisible()
    await expect(page.getByRole('button', { name: /obtenu/ })).toHaveCount(0)
    expect((await answerOf(request.id)).answer).toBeNull()
  })

  test('refuse un paramètre jeton répété', async ({ page }) => {
    const { request } = await createContactedRequest()
    const token = encodeURIComponent(createClaimToken(request.id, 'outcome'))

    const response = await page.goto(`/demande-de-contact/logement-obtenu?jeton=${token}&jeton=${token}`)

    expect(response?.status()).toBe(200)
    await expect(page.getByText('Ce lien n’est plus valide')).toBeVisible()
  })

  test('explique que le lien n’est plus valide quand la demande a disparu entre-temps', async ({ page }) => {
    const { request } = await createContactedRequest()
    await gotoHydrated(page, surveyUrl(createClaimToken(request.id, 'outcome')))
    await getTestDb().delete(contactRequests).where(eq(contactRequests.id, request.id))

    await page.getByRole('button', { name: 'Oui, j’ai obtenu un logement' }).click()

    await expect(page.getByRole('alert').getByText(/Ce lien n’est plus valide/)).toBeVisible()
    await expect(page.getByText(/veuillez réessayer/)).toHaveCount(0)
  })
})
