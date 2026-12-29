/**
 * Jeu de données commun à la base de dev (`pnpm db:seed`) et à la base e2e (`pnpm e2e:seed`).
 *
 * Construit uniquement avec les factories et les tables typées du schéma Drizzle : une évolution du
 * schéma qui casse le seed échoue à la compilation ou au premier lancement (la CI e2e le lance).
 *
 * Trois couches :
 * 1. Socle e2e (ci-dessous) — Saint-Étienne, Roanne, Villars, Paris, Clermont-Ferrand. Les specs y
 *    vérifient des noms, un ordre et une pagination précis : toute modification doit passer `pnpm test:e2e`.
 *    Clermont-Ferrand reste vide : les tests y créent leurs propres résidences.
 * 2. Démonstration (./demo/referential.ts) — Lyon, Villeurbanne, Grenoble, Bordeaux, Dijon : comptes,
 *    bailleurs dans les trois modes de contact, Crous. Hors de portée des recherches des specs.
 * 3. Activité (./demo/activity.ts) — ~6 mois de contacts, candidatures, événements, stats, puis calcul
 *    des métriques mensuelles et purge RGPD par le code de production (./demo/jobs.ts).
 *
 * Données entièrement fictives et déterministes (graine fixe), dates relatives au jour du lancement.
 */
import { and, count, countDistinct, eq, isNotNull, isNull, ne, type SQL } from 'drizzle-orm'
import type { PgTable } from 'drizzle-orm/pg-core'
import { CONTACT_DEACTIVATION_REASONS } from '../../enums/contact-deactivation-reason'
import { EContactStatus } from '../../enums/contact-status'
import { EMonthlyMetric } from '../../enums/monthly-metric'
import { ESearchOutcomeSource, SEARCH_OUTCOME_ANSWERS } from '../../enums/search-outcome'
import {
  contactRequests,
  monthlyMetrics,
  ownerContactDeactivationReasons,
  reminderEmailEvents,
  reminderEmailItems,
  reminderEmails,
  studentSearchOutcomes,
  trackingEvents,
} from '../../server/db/schema'
import { createAcademy, createAccommodation, createCity, createDepartment, createExternalSource } from '../fixtures/factories'
import { squareBoundary } from '../helpers/geo'
import { getTestDb } from '../helpers/test-db'
import { seedActivity } from './demo/activity'
import { runProductionJobs } from './demo/jobs'
import { seedReferential } from './demo/referential'
import { createClock, createRandom } from './random'

export { SEED_ACCOUNTS } from './demo/referential'

const SAINT_ETIENNE: [number, number] = [4.39, 45.44]
const PARIS: [number, number] = [2.35, 48.85]
const CLERMONT_FERRAND: [number, number] = [3.08, 45.78]

export async function seedDataset() {
  const random = createRandom()
  const clock = createClock()

  const { academy } = await seedE2eBase()
  const referential = await seedReferential(academy.id, random, clock)
  await seedActivity(referential, random, clock)
  await runProductionJobs(clock)
  await assertMinimalVolumes()
}

/**
 * Volume minimal attendu par table : un seed qui produit moins (factory cassée, filtre trop strict,
 * purge qui emporte tout) échoue au lieu de livrer des écrans vides. Ajouter ici toute nouvelle table.
 */
const MINIMAL_VOLUMES: [string, PgTable, number][] = [
  ['reminder_email', reminderEmails, 30],
  ['reminder_email_item', reminderEmailItems, 30],
  ['reminder_email_event', reminderEmailEvents, 60],
  ['student_search_outcome', studentSearchOutcomes, 8],
  ['owner_contact_deactivation_reason', ownerContactDeactivationReasons, 5],
]

async function assertMinimalVolumes() {
  const db = getTestDb()
  const missing: string[] = []
  for (const [name, table, minimum] of MINIMAL_VOLUMES) {
    const [{ total }] = await db.select({ total: count() }).from(table)
    if (total < minimum) missing.push(`${name} : ${total} ligne(s), ${minimum} attendue(s) au minimum`)
  }
  const socialHousingClick = eq(trackingEvents.type, 'accommodation.social_housing_click')
  const [socialHousingClicks] = await db
    .select({ total: count(), departments: countDistinct(trackingEvents.departmentId) })
    .from(trackingEvents)
    .where(socialHousingClick)
  if (socialHousingClicks.total < 20) {
    missing.push(`tracking_event (accommodation.social_housing_click) : ${socialHousingClicks.total} ligne(s), 20 attendue(s) au minimum`)
  }
  const [socialHousingMetrics] = await db
    .select({ months: countDistinct(monthlyMetrics.month), departments: countDistinct(monthlyMetrics.scopeId) })
    .from(monthlyMetrics)
    .where(eq(monthlyMetrics.metric, EMonthlyMetric.SOCIAL_HOUSING_CLICK))
  if (socialHousingMetrics.months < 3 || socialHousingMetrics.departments < 2) {
    missing.push('monthly_metric (social_housing_click) : relevé attendu sur au moins trois mois et deux départements')
  }
  if (socialHousingClicks.departments < 2) {
    missing.push('tracking_event (accommodation.social_housing_click) : clics attendus dans au moins deux départements')
  }
  const surveyCases: [string, SQL | undefined][] = [
    ['réponse étudiant « oui »', eq(contactRequests.studentHousingObtained, true)],
    ['réponse étudiant « non »', eq(contactRequests.studentHousingObtained, false)],
    [
      'enquête envoyée restée sans réponse',
      and(isNotNull(contactRequests.outcomeSurveySentAt), isNull(contactRequests.studentHousingObtained)),
    ],
    [
      'réponse étudiant sur une demande tranchée par le gestionnaire',
      and(isNotNull(contactRequests.studentHousingObtained), ne(contactRequests.status, EContactStatus.CONTACTE)),
    ],
  ]
  for (const [label, condition] of surveyCases) {
    const [{ total }] = await db.select({ total: count() }).from(contactRequests).where(condition)
    if (total < 1) missing.push(`contact_request : enquête d'attribution sans cas « ${label} »`)
  }
  for (const answer of SEARCH_OUTCOME_ANSWERS) {
    const [{ total }] = await db.select({ total: count() }).from(studentSearchOutcomes).where(eq(studentSearchOutcomes.answer, answer))
    if (total < 1) missing.push(`student_search_outcome : aucune réponse « ${answer} »`)
  }
  for (const source of Object.values(ESearchOutcomeSource)) {
    const [{ total }] = await db.select({ total: count() }).from(studentSearchOutcomes).where(eq(studentSearchOutcomes.source, source))
    if (total < 1) missing.push(`student_search_outcome : aucune réponse depuis l'e-mail « ${source} »`)
  }
  const [{ total: orphanOutcomes }] = await db
    .select({ total: count() })
    .from(studentSearchOutcomes)
    .where(isNull(studentSearchOutcomes.userId))
  if (orphanOutcomes < 1) missing.push('student_search_outcome : aucune réponse conservée après suppression du compte')
  for (const reason of CONTACT_DEACTIVATION_REASONS) {
    const [{ total }] = await db
      .select({ total: count() })
      .from(ownerContactDeactivationReasons)
      .where(eq(ownerContactDeactivationReasons.reason, reason))
    if (total < 1) missing.push(`owner_contact_deactivation_reason : aucune réponse « ${reason} »`)
  }
  if (missing.length > 0) throw new Error(`Seed incomplet :\n  - ${missing.join('\n  - ')}`)
}

async function seedE2eBase() {
  const academy = await createAcademy({ name: 'Académie de Lyon', slug: 'academie-de-lyon' })
  const department = await createDepartment({ academyId: academy.id, name: 'Loire', code: '42', slug: 'loire' })
  const city = await createCity({
    departmentId: department.id,
    name: 'Saint-Étienne',
    slug: 'saint-etienne',
    postalCodes: ['42000'],
    popular: true,
    boundary: squareBoundary(...SAINT_ETIENNE),
  })

  await createAccommodation(
    {
      name: 'Résidence E2E du Centre',
      slug: 'residence-e2e-du-centre',
      published: true,
      cityId: city.id,
      address: '1 place Jean-Jaurès',
      postalCode: '42000',
      externalUrl: 'https://bailleur.example.com/residence-du-centre',
      phoneNumber: '0477000000',
      geom: { type: 'Point', coordinates: SAINT_ETIENNE },
    },
    [
      { type: 't1', priceMin: 420, priceMax: 520, superficieMin: 18, superficieMax: 25, nbTotal: 30, nbAvailable: 5, colocation: false },
      { type: 't2', priceMin: 580, priceMax: 690, superficieMin: 32, superficieMax: 45, nbTotal: 12, nbAvailable: 2, colocation: false },
    ],
  )

  await createAccommodation(
    {
      name: 'Résidence E2E de la Gare',
      slug: 'residence-e2e-de-la-gare',
      published: true,
      cityId: city.id,
      address: '12 avenue Denfert-Rochereau',
      postalCode: '42000',
      geom: { type: 'Point', coordinates: [SAINT_ETIENNE[0] + 0.01, SAINT_ETIENNE[1] + 0.01] },
    },
    // Plus chère que la Résidence du Centre : permet de tester le filtre « Budget maximum »
    // (la liste garde les résidences dont priceMin <= budget choisi).
    [
      {
        type: 't1_bis',
        priceMin: 650,
        priceMax: 740,
        superficieMin: 22,
        superficieMax: 28,
        nbTotal: 20,
        nbAvailable: 8,
        colocation: false,
      },
    ],
  )

  // Sans logement disponible (et sans liste d'attente) : visible par défaut en fin de liste,
  // masquée par le switch « Logements disponibles ».
  await createAccommodation(
    {
      name: 'Résidence E2E Complète',
      slug: 'residence-e2e-complete',
      published: true,
      cityId: city.id,
      geom: { type: 'Point', coordinates: [SAINT_ETIENNE[0] - 0.01, SAINT_ETIENNE[1] - 0.01] },
    },
    [{ type: 't1', priceMin: 500, priceMax: 560, superficieMin: 18, superficieMax: 22, nbTotal: 10, nbAvailable: 0, colocation: false }],
  )

  // Avec colocation : pour le filtre « Colocation » (nbColivingApartments > 0, renseigné par l'appelant,
  // non dérivé des typologies).
  await createAccommodation(
    {
      name: 'Résidence E2E Coloc',
      slug: 'residence-e2e-coloc',
      published: true,
      cityId: city.id,
      nbColivingApartments: 2,
      geom: { type: 'Point', coordinates: [SAINT_ETIENNE[0] + 0.02, SAINT_ETIENNE[1] - 0.01] },
    },
    [{ type: 't3', priceMin: 450, priceMax: 520, superficieMin: 60, superficieMax: 75, nbTotal: 6, nbAvailable: 2, colocation: true }],
  )

  // Avec logements adaptés PMR : pour le filtre « Adapté PMR » (nbAccessibleApartments > 0).
  await createAccommodation(
    {
      name: 'Résidence E2E PMR',
      slug: 'residence-e2e-pmr',
      published: true,
      cityId: city.id,
      nbAccessibleApartments: 2,
      geom: { type: 'Point', coordinates: [SAINT_ETIENNE[0] - 0.02, SAINT_ETIENNE[1] + 0.01] },
    },
    [{ type: 't2', priceMin: 560, priceMax: 620, superficieMin: 30, superficieMax: 40, nbTotal: 8, nbAvailable: 3, colocation: false }],
  )

  // Résidence Crous : exclue de la vue par défaut, visible via le segment « Crous ».
  const crousResidence = await createAccommodation(
    {
      name: 'Résidence E2E Crous',
      slug: 'residence-e2e-crous',
      published: true,
      cityId: city.id,
      geom: { type: 'Point', coordinates: [SAINT_ETIENNE[0] + 0.015, SAINT_ETIENNE[1] + 0.015] },
    },
    [{ type: 't1', priceMin: 380, priceMax: 430, superficieMin: 16, superficieMax: 20, nbTotal: 50, nbAvailable: 10, colocation: false }],
  )
  await createExternalSource({ accommodationId: crousResidence.id, source: 'crous' })

  // Remplissage pour dépasser la page de 12 : 1 seul logement disponible chacune, donc toujours
  // après les résidences nommées dans le tri par défaut (priorité puis disponibilités décroissantes).
  for (let i = 1; i <= 8; i++) {
    await createAccommodation(
      {
        name: `Résidence E2E Remplissage ${i}`,
        slug: `residence-e2e-remplissage-${i}`,
        published: true,
        cityId: city.id,
        geom: { type: 'Point', coordinates: [SAINT_ETIENNE[0] + 0.002 * i, SAINT_ETIENNE[1] - 0.002 * i] },
      },
      [
        {
          type: 't1',
          priceMin: 700 + i,
          priceMax: 780 + i,
          superficieMin: 18,
          superficieMax: 24,
          nbTotal: 5,
          nbAvailable: 1,
          colocation: false,
        },
      ],
    )
  }

  // Ville sans aucune résidence : pour le scénario « aucun résultat ».
  await createCity({
    departmentId: department.id,
    name: 'Roanne',
    slug: 'roanne',
    postalCodes: ['42300'],
    boundary: squareBoundary(4.07, 46.03),
  })

  // Ville voisine (~5 km) sans résidence propre : la recherche élargie (+10 km) doit
  // remonter les résidences de Saint-Étienne.
  await createCity({
    departmentId: department.id,
    name: 'Villars',
    slug: 'villars',
    postalCodes: ['42390'],
    boundary: squareBoundary(4.46, 45.47, 0.02),
  })

  // Ville des résidences créées par les tests eux-mêmes (e2e/fixtures.ts) : loin de Saint-Étienne,
  // pour ne pas modifier les résultats attendus par les specs de recherche.
  await createCity({
    departmentId: department.id,
    name: 'Clermont-Ferrand',
    slug: 'clermont-ferrand',
    postalCodes: ['63000'],
    boundary: squareBoundary(...CLERMONT_FERRAND),
  })

  // Hors de Saint-Étienne : ne doit PAS apparaître dans la recherche par ville.
  await createAccommodation(
    {
      name: 'Résidence E2E Hors Ville',
      slug: 'residence-e2e-hors-ville',
      published: true,
      geom: { type: 'Point', coordinates: PARIS },
    },
    [{ type: 't1', priceMin: 800, priceMax: 950, superficieMin: 15, superficieMax: 20, nbTotal: 40, nbAvailable: 1, colocation: false }],
  )

  // Non publiée : ne doit jamais apparaître.
  await createAccommodation({
    name: 'Résidence E2E Non Publiée',
    slug: 'residence-e2e-non-publiee',
    published: false,
    cityId: city.id,
    geom: { type: 'Point', coordinates: SAINT_ETIENNE },
  })

  return { academy }
}
