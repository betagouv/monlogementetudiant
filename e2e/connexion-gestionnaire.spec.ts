import { createBailleur, expect, gotoHydrated, test, waitForEmail } from './fixtures'

// Parcours : un gestionnaire se connecte avec le lien reçu par e-mail, ou avec le code quand un
// scanner de mails a consommé le lien avant lui.

async function requestLoginEmail(page: import('@playwright/test').Page, email: string) {
  const since = Date.now()
  await gotoHydrated(page, '/gestionnaire/se-connecter')
  await page.getByLabel('Email').fill(email)
  await page.getByRole('button', { name: 'Recevoir un lien de connexion' }).click()
  const sent = await waitForEmail(email, since)
  return { link: sent.params.MAGIC_LINK, code: sent.params.OTP_CODE }
}

test.describe('Connexion gestionnaire', () => {
  test('se connecte avec le lien reçu par e-mail', async ({ page }) => {
    const { user } = await createBailleur()
    const { link } = await requestLoginEmail(page, user.email)

    await page.goto(link)

    await expect(page).toHaveURL(/\/bailleur\//, { timeout: 30_000 })
  })

  test('se connecte avec le code quand un scanner a consommé le lien, depuis un autre appareil', async ({ page, browser }) => {
    const { user } = await createBailleur()
    const { link, code } = await requestLoginEmail(page, user.email)
    expect(code).toMatch(/^\d{6}$/)

    // Un scanner de mails ouvre le lien de vérification sans les cookies du gestionnaire.
    const verifyUrl = new URL(link).searchParams.get('url')!
    const scanned = await fetch(verifyUrl, { redirect: 'manual', headers: { 'user-agent': 'Mail-Scanner/1.0' } })
    expect(scanned.status).toBeLessThan(400)

    const otherDevice = await browser.newContext()
    const otherPage = await otherDevice.newPage()
    await otherPage.goto(link)
    const codeForm = otherPage.locator('form').filter({ has: otherPage.getByLabel('Code de connexion') })
    await codeForm.getByLabel('Code de connexion').fill(code)
    await codeForm.getByRole('button', { name: 'Se connecter' }).click()

    await expect(otherPage).toHaveURL(/\/bailleur\//, { timeout: 30_000 })
    await otherDevice.close()
  })
})
