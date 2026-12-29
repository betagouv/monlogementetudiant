import { eq } from 'drizzle-orm'
import { getTestDb } from '../src/__tests__/helpers/test-db'
import { ESearchOutcomeAnswer, ESearchOutcomeSource } from '../src/enums/search-outcome'
import { studentSearchOutcomes } from '../src/server/db/schema'
import { createSearchOutcomeToken } from '../src/server/student/search-outcome-token'
import { createAdmin, createStudent, expect, gotoHydrated, signInAsAdmin, test } from './fixtures'

// Parcours : l'étudiant clique sur une des quatre réponses des e-mails d'expiration d'alerte.

const answerUrl = (token: string, answer?: string) =>
  `/alerte-logement/ma-recherche?jeton=${encodeURIComponent(token)}${answer ? `&reponse=${answer}` : ''}`

const outcomesOf = (userId: string) =>
  getTestDb()
    .select({ answer: studentSearchOutcomes.answer, source: studentSearchOutcomes.source })
    .from(studentSearchOutcomes)
    .where(eq(studentSearchOutcomes.userId, userId))

test.describe('Issue de la recherche de logement', () => {
  test('enregistre la réponse en un clic, sans connexion, et la laisse modifier', async ({ page }) => {
    const student = await createStudent()
    const token = createSearchOutcomeToken(student.id, ESearchOutcomeSource.EXPIRY_REMINDER)

    await gotoHydrated(page, answerUrl(token, ESearchOutcomeAnswer.FOUND_VIA_MLE))

    await expect(page.getByRole('heading', { level: 2, name: 'Merci, votre réponse a bien été enregistrée' })).toBeVisible()
    await expect(page.getByText('Vous avez indiqué avoir trouvé un logement via Mon Logement Étudiant.')).toBeVisible()
    expect(await outcomesOf(student.id)).toEqual([
      { answer: ESearchOutcomeAnswer.FOUND_VIA_MLE, source: ESearchOutcomeSource.EXPIRY_REMINDER },
    ])
    expect(new URL(page.url()).searchParams.has('reponse')).toBe(false)

    await page.getByRole('button', { name: 'Modifier ma réponse' }).click()
    await page.getByRole('button', { name: 'J’ai trouvé ailleurs' }).click()
    await expect(page.getByText('Vous avez indiqué avoir trouvé un logement ailleurs.')).toBeVisible()

    await page.reload()
    await expect(page.getByText('Vous avez indiqué avoir trouvé un logement ailleurs.')).toBeVisible()
    expect((await outcomesOf(student.id)).map((row) => row.answer)).toEqual([ESearchOutcomeAnswer.FOUND_ELSEWHERE])
  })

  test('propose de prolonger l’alerte à qui cherche encore', async ({ page }) => {
    const student = await createStudent()
    const token = createSearchOutcomeToken(student.id, ESearchOutcomeSource.DEACTIVATION)

    await gotoHydrated(page, answerUrl(token, ESearchOutcomeAnswer.STILL_SEARCHING))

    await expect(page.getByText('Vous avez indiqué être toujours en recherche.')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Gérer mes alertes' })).toHaveAttribute('href', '/mon-espace/alertes')
  })

  test('propose les quatre réponses quand le lien n’en porte pas de valide', async ({ page }) => {
    const student = await createStudent()
    const token = createSearchOutcomeToken(student.id, ESearchOutcomeSource.EXPIRY_REMINDER)

    await gotoHydrated(page, answerUrl(token, 'autre'))

    for (const name of ['J’ai trouvé via Mon Logement Étudiant', 'J’ai trouvé ailleurs', 'Je cherche encore', 'Je ne cherche plus']) {
      await expect(page.getByRole('button', { name })).toBeVisible()
    }
    expect(await outcomesOf(student.id)).toEqual([])
  })

  test('refuse un lien altéré sans rien enregistrer', async ({ page }) => {
    const student = await createStudent()
    const token = createSearchOutcomeToken(student.id, ESearchOutcomeSource.EXPIRY_REMINDER)

    await gotoHydrated(page, answerUrl(`${token}x`, ESearchOutcomeAnswer.FOUND_VIA_MLE))

    await expect(page.getByText('Ce lien n’est plus valide')).toBeVisible()
    expect(await outcomesOf(student.id)).toEqual([])
  })

  test('affiche les réponses dans les statistiques admin', async ({ page }) => {
    const student = await createStudent()
    await getTestDb()
      .insert(studentSearchOutcomes)
      .values({ userId: student.id, answer: ESearchOutcomeAnswer.FOUND_VIA_MLE, source: ESearchOutcomeSource.EXPIRY_REMINDER })
    const admin = await createAdmin()

    await signInAsAdmin(page, admin.id)
    await gotoHydrated(page, '/administration/usage-etudiants')

    await expect(page.getByRole('heading', { level: 2, name: 'Issue de la recherche' })).toBeVisible()
    await expect(page.getByText(/étudiant\(s\) logé\(s\) via Mon Logement Étudiant/)).toBeVisible()
    const alertEmails = page.getByRole('table', { name: /expiration et de désactivation/ })
    await expect(alertEmails.getByRole('row', { name: /J'ai trouvé via MLE/ })).toContainText(/[1-9]/)
    await expect(
      page.getByRole('table', { name: /Enquête d'obtention de logement/ }).getByRole('row', { name: /Enquêtes envoyées/ }),
    ).toBeVisible()
  })
})
