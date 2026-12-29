import { randomUUID } from 'node:crypto'
import { test as base, expect, type Page } from '@playwright/test'
import { eq } from 'drizzle-orm'
import { createAccommodation, createOwner, createUser } from '../src/__tests__/fixtures/factories'
import { createAdminSessionCookie, SESSION_COOKIE_NAME } from '../src/__tests__/helpers/admin-session'
import { getTestDb, teardownTestDb } from '../src/__tests__/helpers/test-db'
import { createCredentialUser, SEED_PASSWORD } from '../src/__tests__/seed/accounts'
import { EOwnerContactMode } from '../src/enums/owner-contact-mode'
import { accommodationTypologies } from '../src/server/db/schema/accommodation-typologies'
import { cities } from '../src/server/db/schema/cities'
import { externalSources } from '../src/server/db/schema/external-sources'
import { placementSurveyOwners } from '../src/server/db/schema/placement-survey'
import { scholarshipSurveyOwners } from '../src/server/db/schema/scholarship-survey'
import { redirectEmail } from '../src/utils/redirect-email'

/**
 * Données propres à chaque test (tests parallèles) : chaque compte ou résidence créé ici porte un
 * identifiant unique, en plus du socle commun en lecture seule posé par le seed (src/__tests__/seed/dataset.ts).
 */

export const PASSWORD = SEED_PASSWORD

type BailleurPermission = 'manage_residences' | 'manage_applications'

export const uniqueId = () => randomUUID().slice(0, 8)

/** Étudiant au profil complet (sinon la modale « Complétez votre profil » s'ouvre à la connexion). */
export function createStudent(overrides: Partial<Parameters<typeof createUser>[0]> = {}) {
  const id = `e2e-etudiant-${uniqueId()}`
  return createCredentialUser({
    id,
    email: `${id}@e2e.test`,
    name: 'Camille Martin',
    firstname: 'Camille',
    lastname: 'Martin',
    phone: '0612345678',
    birthdate: '2005-03-14',
    scholarshipStatus: 'no',
    ...overrides,
  })
}

/** Administrateur de la plateforme. */
export function createAdmin() {
  const id = `e2e-admin-${uniqueId()}`
  return createUser({ id, email: `${id}@e2e.test`, name: 'Alex Admin', firstname: 'Alex', lastname: 'Admin', role: 'admin' })
}

/**
 * Compte gestionnaire rattaché à un bailleur qui lui est propre. L'enquête flash boursiers est marquée
 * complétée par défaut, sinon sa modale s'ouvre à la connexion.
 */
export async function createBailleur({
  permissions = ['manage_residences', 'manage_applications'],
  bailleurRole = 'administrator',
  contactMode = EOwnerContactMode.NONE,
  scholarshipSurveyPending = false,
  placementSurveyPending = false,
}: {
  permissions?: BailleurPermission[]
  bailleurRole?: 'administrator' | 'gestionnaire'
  contactMode?: EOwnerContactMode
  scholarshipSurveyPending?: boolean
  placementSurveyPending?: boolean
} = {}) {
  const id = `e2e-bailleur-${uniqueId()}`
  const user = await createCredentialUser({
    id,
    email: `${id}@e2e.test`,
    name: 'Dominique Bernard',
    firstname: 'Dominique',
    lastname: 'Bernard',
    role: 'owner',
    bailleurRole,
    bailleurPermissions: permissions,
  })
  const owner = await createOwner({ userId: user.id, name: `Bailleur ${id}`, slug: id, contactMode })
  if (!scholarshipSurveyPending) {
    await getTestDb().insert(scholarshipSurveyOwners).values({ ownerId: owner.id })
  }
  if (!placementSurveyPending) {
    await getTestDb().insert(placementSurveyOwners).values({ ownerId: owner.id, completedAt: new Date() })
  }
  return { user, owner }
}

/**
 * Résidence propre au test, avec des logements disponibles par défaut. Elle est créée à
 * Clermont-Ferrand (ville seedée à part) pour ne pas modifier les résultats de la recherche à Saint-Étienne.
 */
export async function createResidence(
  overrides: Partial<Parameters<typeof createAccommodation>[0]> = {},
  typologies: Parameters<typeof createAccommodation>[1] = [
    { type: 't1', priceMin: 430, priceMax: 510, superficieMin: 18, superficieMax: 24, nbTotal: 20, nbAvailable: 4, colocation: false },
  ],
) {
  const id = uniqueId()
  return createAccommodation(
    {
      name: `Résidence E2E ${id}`,
      slug: `residence-e2e-${id}`,
      published: true,
      cityId: await getCityId('clermont-ferrand'),
      geom: { type: 'Point', coordinates: [3.08, 45.78] },
      ...overrides,
    },
    typologies,
  )
}

/** Rattache une résidence au Crous (source externe `crous`), ce qui change l'affichage de ses disponibilités. */
export async function markAsCrous(accommodationId: number) {
  await getTestDb().insert(externalSources).values({ accommodationId, source: 'crous' })
}

/** Fait remonter la dernière confirmation des disponibilités d'une résidence à la date donnée. */
export async function backdateAvailability(accommodationId: number, date: Date) {
  await getTestDb()
    .update(accommodationTypologies)
    .set({ availabilityUpdatedAt: date })
    .where(eq(accommodationTypologies.accommodationId, accommodationId))
}

/** Date du jour telle qu'affichée dans l'espace gestionnaire (jj/mm/aaaa, heure de Paris). */
export const todayLabel = () => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris' }).format(new Date())

export async function getCityId(slug: string) {
  const [city] = await getTestDb().select({ id: cities.id }).from(cities).where(eq(cities.slug, slug))
  return city.id
}

/**
 * Connexion par mot de passe des étudiants et des gestionnaires. Pour ces derniers, l'UI n'offre que
 * le magic link, mais l'endpoint `/sign-in/email` ne filtre pas leur rôle : on s'appuie dessus pour
 * éviter de tester l'envoi d'email. Les administrateurs passent par `signInAsAdmin`.
 * Le rappel de mise à jour annuelle, qui recouvre l'espace gestionnaire à la connexion, est écarté par défaut.
 */
export async function signIn(page: Page, email: string, { annualUpdateReminder = false } = {}) {
  const response = await page.request.post('/api/auth/sign-in/email', {
    data: { email, password: PASSWORD },
    headers: { origin: process.env.BASE_URL as string },
  })
  expect(response.ok(), `Connexion e2e refusée pour ${email} (${response.status()})`).toBeTruthy()
  if (!annualUpdateReminder) await page.addInitScript(() => sessionStorage.setItem('jde-annual-update-dismissed', 'true'))
}

/** Les administrateurs n'entrent que par ProConnect : leur session est posée directement en base. */
export async function signInAsAdmin(page: Page, userId: string) {
  const value = await createAdminSessionCookie(userId)
  await page
    .context()
    .addCookies([{ name: SESSION_COOKIE_NAME, value, url: process.env.BASE_URL as string, httpOnly: true, sameSite: 'Lax' }])
}

type TSentEmail = { to: string; templateId: number; params: Record<string, string>; receivedAt: number }

/**
 * Dernier e-mail reçu par le faux Brevo (`e2e/mail-sink.mjs`) pour ce destinataire, attendu jusqu'à 15 s.
 * Hors production, l'adresse est réécrite vers `BREVO_REDIRECT_DOMAIN` : on cherche donc cette forme.
 */
export async function waitForEmail(to: string, since = 0): Promise<TSentEmail> {
  const sinkOrigin = new URL(process.env.BREVO_API_URL as string).origin
  const delivered = redirectEmail(to, process.env.BREVO_REDIRECT_DOMAIN as string)
  let latest: TSentEmail | undefined
  await expect
    .poll(
      async () => {
        const response = await fetch(`${sinkOrigin}/emails?to=${encodeURIComponent(delivered)}`)
        const emails = (await response.json()) as TSentEmail[]
        latest = emails.filter((email) => email.receivedAt >= since).at(-1)
        return Boolean(latest)
      },
      { message: `Aucun e-mail reçu pour ${to}`, timeout: 15_000 },
    )
    .toBe(true)
  return latest!
}

/** Les boutons qui ouvrent une modale DSFR ne réagissent qu'une fois la page hydratée. */
export async function gotoHydrated(page: Page, url: string) {
  await page.goto(url)
  await page.waitForLoadState('networkidle')
}

export const test = base.extend<object, { db: ReturnType<typeof getTestDb> }>({
  db: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright exige un objet déstructuré en premier paramètre
    async ({}, use) => {
      await use(getTestDb())
      await teardownTestDb()
    },
    { scope: 'worker', auto: true },
  ],
})

export { expect }
