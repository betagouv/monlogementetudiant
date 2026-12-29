import { and, eq, inArray } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { EContactStatus } from '~/enums/contact-status'
import { ELoginAttemptStatus } from '~/enums/login-attempt-status'
import { EOwnerContactMode } from '~/enums/owner-contact-mode'
import { accommodationTypologies, activityLog, bailleurAccommodationScopes, contactRequests, loginAttempts } from '~/server/db/schema'
import { typologyDraft } from '~/server/lib/typologies'
import { formatDay } from '~/utils/formatDate'
import { createAcademy, createAccommodation, createCity, createDepartment, createOwner, createUser } from './fixtures/factories'
import { getTestDb } from './helpers/test-db'
import './helpers/setup-integration'

const mockSession = vi.hoisted(() => ({
  current: null as null | { user: { role: 'admin' | 'owner' | 'user' } },
}))

vi.mock('~/services/better-auth', () => ({
  getServerSession: vi.fn(() => mockSession.current),
}))

import { GET } from '~/app/api/admin/residences/suivi-coordonnees/export/route'

const DAY_MS = 24 * 60 * 60 * 1000
const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS)

async function readCsv(response: Response) {
  const [headerLine, ...rows] = (await response.text()).replace(/^﻿/, '').split('\n')
  const headers = headerLine.split(';')
  return rows.map((line) => Object.fromEntries(line.split(';').map((value, index) => [headers[index], value])))
}

beforeEach(async () => {
  mockSession.current = { user: { role: 'admin' } }
  await getTestDb()
    .delete(activityLog)
    .where(inArray(activityLog.action, ['owner.contact_mode_updated', 'accommodation.applications_resumed']))
})

describe('GET /api/admin/residences/suivi-coordonnees/export', () => {
  it('refuse un visiteur non administrateur', async () => {
    mockSession.current = { user: { role: 'owner' } }

    const response = await GET()

    expect(response.status).toBe(401)
  })

  it('agrège par résidence les ayants droit, l’activation et le traitement des coordonnées', async () => {
    const db = getTestDb()
    const owner = await createOwner({ name: 'Bailleur Suivi', slug: 'bailleur-suivi', contactMode: EOwnerContactMode.CONTACTS })
    const open = await createAccommodation({ name: 'Résidence Ouverte', slug: 'residence-ouverte', ownerId: owner.id })
    const suspended = await createAccommodation({
      name: 'Résidence Suspendue',
      slug: 'residence-suspendue',
      ownerId: owner.id,
      applicationsSuspendedAt: daysAgo(1),
    })

    await createUser({
      id: 'admin-bailleur',
      email: 'admin@suivi.fr',
      role: 'owner',
      firstname: 'Alice',
      lastname: 'Admin',
      ownerId: owner.id,
      bailleurRole: 'administrator',
    })
    await createUser({
      id: 'gestionnaire-restreint',
      email: 'restreint@suivi.fr',
      role: 'owner',
      firstname: 'Rémi',
      lastname: 'Restreint',
      ownerId: owner.id,
      bailleurRole: 'gestionnaire',
      bailleurPermissions: ['manage_applications'],
      applicationScopeRestricted: true,
    })
    await createUser({
      id: 'gestionnaire-residences',
      email: 'residences@suivi.fr',
      role: 'owner',
      ownerId: owner.id,
      bailleurRole: 'gestionnaire',
      bailleurPermissions: ['manage_residences'],
    })
    await db.insert(bailleurAccommodationScopes).values({ userId: 'gestionnaire-restreint', accommodationId: suspended.id })

    const gestionnaireLogin = daysAgo(3)
    await db.insert(loginAttempts).values([
      {
        userId: 'admin-bailleur',
        ownerId: owner.id,
        role: 'owner',
        tokenHash: 'a',
        expiresAt: daysAgo(-1),
        status: ELoginAttemptStatus.COMPLETED,
        verifiedAt: daysAgo(10),
      },
      {
        userId: 'gestionnaire-restreint',
        ownerId: owner.id,
        role: 'owner',
        tokenHash: 'b',
        expiresAt: daysAgo(-1),
        status: ELoginAttemptStatus.COMPLETED,
        verifiedAt: gestionnaireLogin,
      },
    ])

    const activatedAt = daysAgo(45)
    await db.insert(activityLog).values({
      action: 'owner.contact_mode_updated',
      entityType: 'owner',
      entityId: String(owner.id),
      ownerId: owner.id,
      createdAt: activatedAt,
      metadata: { diff: { contactMode: { old: EOwnerContactMode.NONE, new: EOwnerContactMode.CONTACTS } } },
    })

    const reviewedAt = daysAgo(2)
    const lastReceived = daysAgo(5)
    await db.insert(contactRequests).values([
      {
        accommodationId: open.id,
        email: 'traite@x.fr',
        confirmedAt: daysAgo(8),
        createdAt: daysAgo(8),
        status: EContactStatus.CONTACTE,
        reviewedAt,
      },
      { accommodationId: open.id, email: 'attente@x.fr', confirmedAt: lastReceived, createdAt: lastReceived },
      { accommodationId: open.id, email: 'expire@x.fr', confirmedAt: daysAgo(40), createdAt: daysAgo(40) },
      { accommodationId: open.id, email: 'non-confirme@x.fr', createdAt: daysAgo(1) },
    ])

    const rows = await readCsv(await GET())
    const openRow = rows.find((row) => row['Résidence'] === 'Résidence Ouverte')
    const suspendedRow = rows.find((row) => row['Résidence'] === 'Résidence Suspendue')

    expect(openRow).toMatchObject({
      ID: String(open.id),
      Gestionnaire: 'Bailleur Suivi',
      'Administrateurs (nom et email)': 'Alice Admin <admin@suivi.fr>',
      'Dernière connexion d’un administrateur': formatDay(daysAgo(10)),
      'Dépôt de coordonnées activé': 'oui',
      'Date d’activation du dépôt': formatDay(activatedAt),
      'Coordonnées reçues': '3',
      'Dernière réception': formatDay(lastReceived),
      'Coordonnées traitées': '1',
      'Dernier changement de statut': formatDay(reviewedAt),
      'En attente de traitement': '1',
      'Expirées sans traitement': '1',
    })
    expect(suspendedRow).toMatchObject({
      'Administrateurs (nom et email)': 'Alice Admin <admin@suivi.fr>, Rémi Restreint <restreint@suivi.fr>',
      'Dernière connexion d’un administrateur': formatDay(gestionnaireLogin),
      'Dépôt de coordonnées activé': 'non',
      'Date d’activation du dépôt': '',
      'Coordonnées reçues': '0',
    })
  })

  it('indique les résidences mises en pause ou suspendues, avec le motif, la date et l’auteur de la pause', async () => {
    const owner = await createOwner({ name: 'Bailleur Pause', slug: 'bailleur-pause', contactMode: EOwnerContactMode.CONTACTS })
    await createUser({
      id: 'auteur-pause',
      email: 'pause@suivi.fr',
      role: 'owner',
      firstname: 'Paul',
      lastname: 'Pause',
      ownerId: owner.id,
      bailleurRole: 'administrator',
    })
    const pausedAt = daysAgo(4)
    const suspendedAt = daysAgo(2)
    await createAccommodation({
      name: 'Résidence En Pause',
      slug: 'residence-en-pause',
      ownerId: owner.id,
      applicationsSuspendedAt: pausedAt,
      applicationsSuspensionReason: 'manual',
      applicationsSuspendedById: 'auteur-pause',
    })
    await createAccommodation({
      name: 'Résidence Inactive',
      slug: 'residence-inactive',
      ownerId: owner.id,
      applicationsSuspendedAt: suspendedAt,
      applicationsSuspensionReason: 'unprocessed_applications',
    })
    await createAccommodation({ name: 'Résidence Active', slug: 'residence-active', ownerId: owner.id })

    const rows = await readCsv(await GET())

    expect(rows.find((row) => row['Résidence'] === 'Résidence En Pause')).toMatchObject({
      'Pause ou suspension': 'Mise en pause par le gestionnaire',
      'Date de pause ou suspension': formatDay(pausedAt),
      'Mise en pause par': 'Paul Pause <pause@suivi.fr>',
    })
    expect(rows.find((row) => row['Résidence'] === 'Résidence Inactive')).toMatchObject({
      'Pause ou suspension': 'Suspension automatique : candidatures non traitées',
      'Date de pause ou suspension': formatDay(suspendedAt),
      'Mise en pause par': '',
    })
    expect(rows.find((row) => row['Résidence'] === 'Résidence Active')).toMatchObject({
      'Pause ou suspension': '',
      'Date de pause ou suspension': '',
      'Mise en pause par': '',
    })
  })

  it('ne compte pas comme actif le dépôt d’une résidence dépubliée', async () => {
    const owner = await createOwner({ name: 'Bailleur Hors Ligne', slug: 'bailleur-hors-ligne', contactMode: EOwnerContactMode.CONTACTS })
    await createAccommodation({ name: 'Résidence Hors Ligne', slug: 'residence-hors-ligne', ownerId: owner.id, published: false })

    const rows = await readCsv(await GET())

    expect(rows.find((row) => row['Résidence'] === 'Résidence Hors Ligne')?.['Dépôt de coordonnées activé']).toBe('non')
  })

  it('compte les attributions renseignées, refusées et à renseigner, anonymisées comprises', async () => {
    const owner = await createOwner({ name: 'Bailleur Attribution', slug: 'bailleur-attribution-export' })
    const residence = await createAccommodation({ name: 'Résidence Attribution', slug: 'residence-attribution-export', ownerId: owner.id })
    const base = { accommodationId: residence.id, confirmedAt: daysAgo(3), createdAt: daysAgo(3) }
    await getTestDb()
      .insert(contactRequests)
      .values([
        { ...base, email: 'oui@x.fr', status: EContactStatus.LOGEMENT_ATTRIBUE },
        { ...base, email: 'non@x.fr', status: EContactStatus.NON_RETENU, contactedAt: daysAgo(2) },
        { ...base, email: 'nr1@x.fr', status: EContactStatus.CONTACTE },
        { ...base, email: '', status: EContactStatus.CONTACTE },
      ])

    const rows = await readCsv(await GET())
    const row = rows.find((item) => item['Résidence'] === 'Résidence Attribution')!

    expect([row['Attribution : oui'], row['Attribution : non'], row['Attribution : non renseigné']]).toEqual(['1', '1', '2'])
  })

  it('comble les attributions non renseignées avec la réponse de l’étudiant, sans primer sur le gestionnaire', async () => {
    const owner = await createOwner({ name: 'Bailleur Enquête', slug: 'bailleur-enquete-export' })
    const residence = await createAccommodation({ name: 'Résidence Enquête', slug: 'residence-enquete-export', ownerId: owner.id })
    const base = { accommodationId: residence.id, confirmedAt: daysAgo(12), createdAt: daysAgo(12), contactedAt: daysAgo(9) }
    await getTestDb()
      .insert(contactRequests)
      .values([
        { ...base, email: 'oui@x.fr', status: EContactStatus.CONTACTE, studentHousingObtained: true },
        { ...base, email: 'non@x.fr', status: EContactStatus.CONTACTE, studentHousingObtained: false },
        { ...base, email: 'nr@x.fr', status: EContactStatus.CONTACTE },
        { ...base, email: 'attribue@x.fr', status: EContactStatus.LOGEMENT_ATTRIBUE, studentHousingObtained: false },
        { ...base, email: 'refuse@x.fr', status: EContactStatus.NON_RETENU, studentHousingObtained: true },
      ])

    const rows = await readCsv(await GET())
    const row = rows.find((item) => item['Résidence'] === 'Résidence Enquête')!

    expect([row['Attribution : oui'], row['Attribution : non'], row['Attribution : non renseigné']]).toEqual(['2', '2', '1'])
  })

  it('indique la ville, le nombre de logements disponibles et la dernière mise à jour de la disponibilité', async () => {
    const db = getTestDb()
    const academy = await createAcademy({ name: 'Académie Suivi Ville' })
    const department = await createDepartment({ academyId: academy.id, name: 'Département Suivi Ville', code: '87' })
    const city = await createCity({ departmentId: department.id, name: 'Limoges', slug: 'limoges-suivi', postalCodes: ['87000'] })
    const owner = await createOwner({ name: 'Bailleur Dispo', slug: 'bailleur-dispo-export' })
    const renseignee = await createAccommodation(
      { name: 'Résidence Renseignée', slug: 'residence-renseignee', ownerId: owner.id, cityId: city.id },
      [typologyDraft('t1', { nbTotal: 10, nbAvailable: 2 }), typologyDraft('t2', { nbTotal: 5, nbAvailable: 1 })],
    )
    await createAccommodation({ name: 'Résidence Inconnue', slug: 'residence-inconnue', ownerId: owner.id }, [
      typologyDraft('t1', { nbTotal: 4 }),
    ])

    const olderUpdate = daysAgo(20)
    const lastUpdate = daysAgo(6)
    await db
      .update(accommodationTypologies)
      .set({ availabilityUpdatedAt: olderUpdate })
      .where(and(eq(accommodationTypologies.accommodationId, renseignee.id), eq(accommodationTypologies.type, 't1')))
    await db
      .update(accommodationTypologies)
      .set({ availabilityUpdatedAt: lastUpdate })
      .where(and(eq(accommodationTypologies.accommodationId, renseignee.id), eq(accommodationTypologies.type, 't2')))

    const rows = await readCsv(await GET())

    expect(rows.find((row) => row['Résidence'] === 'Résidence Renseignée')).toMatchObject({
      Ville: 'Limoges',
      'Logements disponibles': '3',
      'Dernière mise à jour de la disponibilité': formatDay(lastUpdate),
    })
    expect(rows.find((row) => row['Résidence'] === 'Résidence Inconnue')).toMatchObject({
      'Logements disponibles': '',
      'Dernière mise à jour de la disponibilité': '',
    })
  })
})
