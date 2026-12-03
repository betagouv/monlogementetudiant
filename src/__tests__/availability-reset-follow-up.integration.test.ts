import { readFileSync } from 'node:fs'
import { and, eq, sql } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { EOwnerContactMode } from '~/enums/owner-contact-mode'
import {
  captureAvailabilitySnapshot,
  loadAvailabilityByOwner,
  loadAvailabilityFollowUp,
  loadAvailabilitySnapshotRows,
} from '~/server/admin/availability-follow-up'
import { runStaleAvailabilityReset } from '~/server/bailleur/stale-availability-reset'
import { accommodationTypologies } from '~/server/db/schema/accommodation-typologies'
import { accommodations } from '~/server/db/schema/accommodations'
import { activityLog } from '~/server/db/schema/activity-log'
import { user } from '~/server/db/schema/auth'
import { availabilityFollowUpSnapshots } from '~/server/db/schema/availability-snapshots'
import { mergeTypologies, persistTypologies, syncTypologies, typologyDraft } from '~/server/lib/typologies'
import { DAY_MS } from '~/utils/time'
import { createAccommodation, createOwner, createUser } from './fixtures/factories'
import { getTestDb } from './helpers/test-db'
import './helpers/setup-integration'
import { ownerCaller } from './helpers/test-caller'

vi.mock('~/services/better-auth', async () => {
  const actual = await vi.importActual<typeof import('~/services/better-auth')>('~/services/better-auth')
  return { ...actual, auth: { ...actual.auth, api: { ...actual.auth.api, signInMagicLink: vi.fn().mockResolvedValue(undefined) } } }
})
vi.mock('next/headers', () => ({ headers: () => new Headers() }))
vi.mock('~/server/services/brevo', async () => {
  const actual = await vi.importActual<typeof import('~/server/services/brevo')>('~/server/services/brevo')
  return {
    ...actual,
    sendAvailabilityResetWarningEmail: vi.fn().mockResolvedValue(undefined),
    sendAvailabilityResetDoneEmail: vi.fn().mockResolvedValue(undefined),
    sendAvailabilityMonthlyRecapEmail: vi.fn().mockResolvedValue(undefined),
    sendApplicationsInactivityWarningEmail: vi.fn().mockResolvedValue(undefined),
    sendApplicationsAutoSuspendedEmail: vi.fn().mockResolvedValue(undefined),
    sendApplicationsStaleAvailabilitySuspendedEmail: vi.fn().mockResolvedValue(undefined),
  }
})

const daysAgo = (n: number) => new Date(Date.now() - n * DAY_MS)
const daysAhead = (n: number) => new Date(Date.now() + n * DAY_MS)

const OWNER_NAME = 'Bailleur Cycle'

let ownerId: number
let res: { id: number; slug: string }

const stampAvailability = (at: Date, accommodationId = res.id) =>
  getTestDb()
    .update(accommodationTypologies)
    .set({ availabilityUpdatedAt: at, availabilityUpdatedBy: 'test-owner-id' })
    .where(eq(accommodationTypologies.accommodationId, accommodationId))

const readResidence = async (id = res.id) => {
  const [row] = await getTestDb().select().from(accommodations).where(eq(accommodations.id, id))
  return row
}

const followUpRow = async (now: Date) => {
  const row = (await loadAvailabilityByOwner(now)).find((r) => r.ownerName === OWNER_NAME)
  if (!row) throw new Error('Bailleur absent du suivi')
  return { segment: row.segment, recent: row.recent.residences, stale: row.stale.residences, missing: row.missing.residences }
}

/** Alerte à J+0 (dispo vieille de 30 jours), remise à zéro 7 jours plus tard ; renvoie la date de la remise à zéro. */
async function resetResidence(from = new Date(), expectedResets = 1) {
  await runStaleAvailabilityReset({ now: from })
  const resetAt = new Date(from.getTime() + 7 * DAY_MS)
  expect(await runStaleAvailabilityReset({ now: resetAt })).toMatchObject({ reset: expectedResets })
  return resetAt
}

beforeEach(async () => {
  await getTestDb().delete(activityLog)
  await createUser({ id: 'test-owner-id', name: 'Test Owner', firstname: 'Alice', email: 'owner@test.com', role: 'owner' })
  const owner = await createOwner({
    name: OWNER_NAME,
    slug: 'bailleur-cycle',
    userId: 'test-owner-id',
    contactMode: EOwnerContactMode.NONE,
  })
  ownerId = owner.id
  await getTestDb().update(user).set({ bailleurRole: 'administrator', ownerId }).where(eq(user.id, 'test-owner-id'))
  res = await createAccommodation({ slug: 'res-cycle', name: 'Res Cycle', ownerId, nbTotalApartments: 15, createdAt: daysAgo(100) }, [
    typologyDraft('t1', { nbTotal: 10, nbAvailable: 2 }),
    typologyDraft('t2', { nbTotal: 5, nbAvailable: 1 }),
  ])
  await stampAvailability(daysAgo(30))
})

describe('remise à zéro automatique et suivi des disponibilités', () => {
  it('date la remise à zéro et classe la résidence en màj irrégulière, pas en jamais renseignée', async () => {
    expect((await readResidence()).availabilityResetAt).toBeNull()

    const resetAt = await resetResidence()

    expect((await readResidence()).availabilityResetAt).toEqual(resetAt)
    expect(await followUpRow(resetAt)).toEqual({ segment: 'irregular', recent: 0, stale: 1, missing: 0 })
  })

  it('laisse en jamais renseignée, sans date, une résidence que personne n’a jamais renseignée', async () => {
    const never = await createAccommodation({ slug: 'res-jamais', name: 'Res Jamais', ownerId, nbTotalApartments: 8 }, [
      typologyDraft('t1', { nbTotal: 8, nbAvailable: null }),
    ])

    const resetAt = await resetResidence()

    expect((await readResidence(never.id)).availabilityResetAt).toBeNull()
    expect(await followUpRow(resetAt)).toEqual({ segment: 'irregular', recent: 0, stale: 1, missing: 1 })
  })

  it('classe en mauvais élève un bailleur qui n’a jamais rien renseigné, même à côté d’une remise à zéro ailleurs', async () => {
    const other = await createOwner({ name: 'Bailleur Vide', slug: 'bailleur-vide' })
    await createAccommodation({ slug: 'res-vide', name: 'Res Vide', ownerId: other.id }, [
      typologyDraft('t1', { nbTotal: 4, nbAvailable: null }),
    ])

    const resetAt = await resetResidence()

    expect((await loadAvailabilityByOwner(resetAt)).find((r) => r.ownerName === 'Bailleur Vide')?.segment).toBe('bad')
  })

  it('repasse à jour quand le gestionnaire ressaisit ses disponibilités, sans compter la résidence deux fois', async () => {
    const resetAt = await resetResidence()

    await ownerCaller.bailleur.updateAvailability({
      slug: res.slug,
      availability: [
        { type: 't1', nbAvailable: 3 },
        { type: 't2', nbAvailable: 0 },
      ],
    })

    expect(await followUpRow(resetAt)).toEqual({ segment: 'good', recent: 1, stale: 0, missing: 0 })
    expect((await readResidence()).availabilityResetAt).toBeNull()
  })

  it('repasse à jour dès qu’une seule typologie est ressaisie', async () => {
    const resetAt = await resetResidence()

    await ownerCaller.bailleur.updateAvailability({ slug: res.slug, availability: [{ type: 't1', nbAvailable: 1 }] })

    expect(await followUpRow(resetAt)).toEqual({ segment: 'good', recent: 1, stale: 0, missing: 0 })
    expect((await readResidence()).availabilityResetAt).toBeNull()
  })

  it('repasse à jour après une confirmation en un clic, qui met les typologies vides à zéro', async () => {
    const resetAt = await resetResidence()

    await ownerCaller.bailleur.confirmAvailability({ all: true })

    const typologies = await getTestDb()
      .select({ nbAvailable: accommodationTypologies.nbAvailable })
      .from(accommodationTypologies)
      .where(eq(accommodationTypologies.accommodationId, res.id))
    expect(typologies.map((t) => t.nbAvailable)).toEqual([0, 0])
    expect(await followUpRow(resetAt)).toEqual({ segment: 'good', recent: 1, stale: 0, missing: 0 })
    expect((await readResidence()).availabilityResetAt).toBeNull()
  })

  it('juge une résidence ressaisie sur sa date de mise à jour, plus sur la remise à zéro passée', async () => {
    await resetResidence()
    await ownerCaller.bailleur.updateAvailability({ slug: res.slug, availability: [{ type: 't1', nbAvailable: 1 }] })

    expect(await followUpRow(daysAhead(20))).toEqual({ segment: 'good', recent: 1, stale: 0, missing: 0 })
    expect(await followUpRow(daysAhead(40))).toEqual({ segment: 'irregular', recent: 0, stale: 1, missing: 0 })
  })

  it('retient la date de la dernière remise à zéro quand la résidence est vidée une seconde fois', async () => {
    const firstReset = await resetResidence()
    await ownerCaller.bailleur.updateAvailability({ slug: res.slug, availability: [{ type: 't1', nbAvailable: 1 }] })

    const secondReset = await resetResidence(daysAhead(37))

    expect(secondReset > firstReset).toBe(true)
    expect((await readResidence()).availabilityResetAt).toEqual(secondReset)
    expect(await followUpRow(secondReset)).toEqual({ segment: 'irregular', recent: 0, stale: 1, missing: 0 })
  })

  it('compte la résidence vidée en màj irrégulière dans le tableau global', async () => {
    await createAccommodation({ slug: 'res-jamais', name: 'Res Jamais', ownerId, nbTotalApartments: 8 }, [
      typologyDraft('t1', { nbTotal: 8, nbAvailable: null }),
    ])
    const resetAt = await resetResidence()

    const global = await loadAvailabilityFollowUp(resetAt)

    expect(global.ancienne.count).toBe(1)
    expect(global.nonRenseignee.count).toBe(1)
    expect(global.recent.count).toBe(0)
    expect(global.total.count).toBe(2)
  })

  it('fige la résidence vidée en màj irrégulière dans le relevé mensuel', async () => {
    const resetAt = await resetResidence()

    await captureAvailabilitySnapshot(resetAt)

    const [snapshot] = await getTestDb()
      .select()
      .from(availabilityFollowUpSnapshots)
      .where(eq(availabilityFollowUpSnapshots.ownerId, ownerId))
    expect(snapshot).toMatchObject({
      recentResidences: 0,
      staleResidences: 1,
      missingResidences: 0,
      staleApartments: 15,
      missingApartments: 0,
    })
    expect((await loadAvailabilitySnapshotRows()).find((row) => row.ownerId === ownerId)?.segment).toBe('irregular')
  })
})

describe('reprise d’un relevé mensuel pris avant la mise en production', () => {
  const ownerSnapshots = () =>
    getTestDb()
      .select()
      .from(availabilityFollowUpSnapshots)
      .where(eq(availabilityFollowUpSnapshots.ownerId, ownerId))
      .orderBy(availabilityFollowUpSnapshots.capturedOn)

  it('remplace le relevé à la date demandée avec l’état actuel, sans toucher aux autres relevés', async () => {
    const resetAt = await resetResidence()
    await captureAvailabilitySnapshot(resetAt, '2026-11-01')
    // Relevé pris par l'ancien code : la remise à zéro n'était pas datée, la résidence passait pour jamais renseignée.
    const resetDate = (await readResidence()).availabilityResetAt
    await getTestDb().update(accommodations).set({ availabilityResetAt: null }).where(eq(accommodations.id, res.id))
    await captureAvailabilitySnapshot(resetAt, '2026-12-01')
    expect((await ownerSnapshots()).map((row) => [row.capturedOn, row.staleResidences, row.missingResidences])).toEqual([
      ['2026-11-01', 1, 0],
      ['2026-12-01', 0, 1],
    ])

    // Mise en production : le rattrapage date la remise à zéro, puis le relevé de décembre est repris.
    await getTestDb().update(accommodations).set({ availabilityResetAt: resetDate }).where(eq(accommodations.id, res.id))
    const result = await captureAvailabilitySnapshot(new Date(resetAt.getTime() + 2 * DAY_MS), '2026-12-01')

    expect(result.capturedOn).toBe('2026-12-01')
    expect((await ownerSnapshots()).map((row) => [row.capturedOn, row.staleResidences, row.missingResidences])).toEqual([
      ['2026-11-01', 1, 0],
      ['2026-12-01', 1, 0],
    ])
  })

  it('date le relevé du jour quand aucune date n’est demandée', async () => {
    const now = new Date('2026-12-08T10:00:00Z')

    expect((await captureAvailabilitySnapshot(now)).capturedOn).toBe('2026-12-08')
  })
})

describe('effacement de la date de remise à zéro quand les disponibilités reviennent', () => {
  it('l’efface quand un flux API fournit de nouveau les disponibilités', async () => {
    await resetResidence()

    await syncTypologies(getTestDb(), res.id, [typologyDraft('t1', { nbTotal: 10, nbAvailable: 4 }), typologyDraft('t2', { nbTotal: 5 })], {
      availabilityFeed: true,
    })

    expect((await readResidence()).availabilityResetAt).toBeNull()
    expect(await followUpRow(new Date())).toEqual({ segment: 'good', recent: 1, stale: 0, missing: 0 })
  })

  it('l’efface quand l’import ARPEJ fusionne une disponibilité', async () => {
    await resetResidence()

    await mergeTypologies(getTestDb(), res.id, [{ type: 't1', nbAvailable: 6 }], { availabilityFeed: true })

    expect((await readResidence()).availabilityResetAt).toBeNull()
  })

  it('le garde quand un import ne fournit que les loyers ou les surfaces', async () => {
    const resetAt = await resetResidence()

    await mergeTypologies(getTestDb(), res.id, [{ type: 't1', priceMin: 400, priceMax: 450 }])

    expect((await readResidence()).availabilityResetAt).toEqual(resetAt)
    expect(await followUpRow(resetAt)).toEqual({ segment: 'irregular', recent: 0, stale: 1, missing: 0 })
  })

  it('l’efface quand un import CSV ponctuel écrit une disponibilité, même sans l’horodater', async () => {
    await resetResidence()

    await syncTypologies(getTestDb(), res.id, [typologyDraft('t1', { nbTotal: 10, nbAvailable: 2 })])

    expect((await readResidence()).availabilityResetAt).toBeNull()
    // Disponibilité présente mais non horodatée : màj irrégulière, comme les données d'avant le suivi.
    expect(await followUpRow(new Date())).toEqual({ segment: 'irregular', recent: 0, stale: 1, missing: 0 })
  })

  it('le garde quand le gestionnaire enregistre sa fiche sans saisir de disponibilité', async () => {
    const resetAt = await resetResidence()

    await persistTypologies(getTestDb(), res.id, [typologyDraft('t1', { nbTotal: 12 }), typologyDraft('t2', { nbTotal: 5 })], {
      updatedBy: 'test-owner-id',
    })

    expect((await readResidence()).availabilityResetAt).toEqual(resetAt)
  })

  it('n’efface que la date de la résidence ressaisie', async () => {
    const other = await createAccommodation({ slug: 'res-voisine', name: 'Res Voisine', ownerId, createdAt: daysAgo(100) }, [
      typologyDraft('t1', { nbTotal: 8, nbAvailable: 1 }),
    ])
    await stampAvailability(daysAgo(30), other.id)
    const resetAt = await resetResidence(new Date(), 2)

    await ownerCaller.bailleur.updateAvailability({ slug: res.slug, availability: [{ type: 't1', nbAvailable: 1 }] })

    expect((await readResidence()).availabilityResetAt).toBeNull()
    expect((await readResidence(other.id)).availabilityResetAt).toEqual(resetAt)
  })
})

describe('rattrapage des remises à zéro passées (migration 0107)', () => {
  const backfill = readFileSync('drizzle/0107_availability_reset_at.sql', 'utf8')
    .split('--> statement-breakpoint')
    .map((statement) => statement.trim())
    .find((statement) => statement.startsWith('UPDATE'))

  const runBackfill = async () => {
    if (!backfill) throw new Error('Requête de rattrapage introuvable dans la migration')
    await getTestDb().update(accommodations).set({ availabilityResetAt: null })
    await getTestDb().execute(sql.raw(backfill))
  }

  const empty = (accommodationId: number) =>
    getTestDb()
      .update(accommodationTypologies)
      .set({ nbAvailable: null, availabilityUpdatedAt: null })
      .where(eq(accommodationTypologies.accommodationId, accommodationId))

  const logReset = (values: { ownerId: number; name: string; slug: string; at: Date }) =>
    getTestDb()
      .insert(activityLog)
      .values({
        action: 'accommodation.availability_auto_reset',
        entityType: 'accommodation',
        entityName: values.name,
        ownerId: values.ownerId,
        ownerName: OWNER_NAME,
        metadata: { slug: values.slug, lastAvailabilityAt: daysAgo(90).toISOString() },
        createdAt: values.at,
      })

  const resetAtOf = async (id: number) => (await readResidence(id)).availabilityResetAt

  const logAvailabilityAction = (values: {
    action: 'accommodation.availability_updated' | 'accommodation.availability_confirmed' | 'accommodation.updated'
    at: Date
    diff?: Record<string, { old: number | null; new: number | null }>
  }) =>
    getTestDb()
      .insert(activityLog)
      .values({
        action: values.action,
        entityType: 'accommodation',
        entityName: 'Res Cycle',
        ownerId,
        ownerName: OWNER_NAME,
        metadata: values.diff === undefined ? { slug: 'res-cycle' } : { slug: 'res-cycle', diff: values.diff },
        createdAt: values.at,
      })

  it('date une résidence encore vide à partir de sa remise à zéro journalisée', async () => {
    const at = daysAgo(28)
    await empty(res.id)
    await logReset({ ownerId, name: 'Res Cycle', slug: 'res-cycle', at })

    await runBackfill()

    expect(await resetAtOf(res.id)).toEqual(at)
  })

  it('retient la remise à zéro la plus récente', async () => {
    const latest = daysAgo(5)
    await empty(res.id)
    await logReset({ ownerId, name: 'Res Cycle', slug: 'res-cycle', at: daysAgo(60) })
    await logReset({ ownerId, name: 'Res Cycle', slug: 'res-cycle', at: latest })

    await runBackfill()

    expect(await resetAtOf(res.id)).toEqual(latest)
  })

  it('retrouve une résidence renommée depuis sa remise à zéro, par son slug', async () => {
    const at = daysAgo(12)
    await empty(res.id)
    await logReset({ ownerId, name: 'Ancien Nom', slug: 'res-cycle', at })

    await runBackfill()

    expect(await resetAtOf(res.id)).toEqual(at)
  })

  it('ne date pas un homonyme à partir de la remise à zéro d’une autre résidence du bailleur', async () => {
    const homonym = await createAccommodation({ slug: 'res-cycle-2', name: 'Res Cycle', ownerId }, [
      typologyDraft('t1', { nbTotal: 6, nbAvailable: null }),
    ])
    const at = daysAgo(12)
    await empty(res.id)
    await logReset({ ownerId, name: 'Res Cycle', slug: 'res-cycle', at })

    await runBackfill()

    expect(await resetAtOf(res.id)).toEqual(at)
    expect(await resetAtOf(homonym.id)).toBeNull()
  })

  it('ne date pas une résidence ressaisie après sa remise à zéro puis vidée à la main', async () => {
    await empty(res.id)
    await logReset({ ownerId, name: 'Res Cycle', slug: 'res-cycle', at: daysAgo(20) })
    await logAvailabilityAction({
      action: 'accommodation.availability_updated',
      at: daysAgo(10),
      diff: { 'typologies.t1.nbAvailable': { old: null, new: 2 } },
    })
    await logAvailabilityAction({
      action: 'accommodation.availability_updated',
      at: daysAgo(5),
      diff: { 'typologies.t1.nbAvailable': { old: 2, new: null } },
    })

    await runBackfill()

    expect(await resetAtOf(res.id)).toBeNull()
  })

  it('ne date pas une résidence vidée à la main après une ressaisie non journalisée (import CSV)', async () => {
    await empty(res.id)
    await logReset({ ownerId, name: 'Res Cycle', slug: 'res-cycle', at: daysAgo(20) })
    await logAvailabilityAction({
      action: 'accommodation.availability_updated',
      at: daysAgo(5),
      diff: { 'typologies.t1.nbAvailable': { old: 2, new: null } },
    })

    await runBackfill()

    expect(await resetAtOf(res.id)).toBeNull()
  })

  it('ne date pas une résidence ressaisie puis vidée depuis l’édition complète de la fiche', async () => {
    await empty(res.id)
    await logReset({ ownerId, name: 'Res Cycle', slug: 'res-cycle', at: daysAgo(20) })
    await logAvailabilityAction({
      action: 'accommodation.updated',
      at: daysAgo(10),
      diff: { 'typologies.t1.nbAvailable': { old: null, new: 2 } },
    })
    await logAvailabilityAction({
      action: 'accommodation.updated',
      at: daysAgo(5),
      diff: { 'typologies.t1.nbAvailable': { old: 2, new: null } },
    })

    await runBackfill()

    expect(await resetAtOf(res.id)).toBeNull()
  })

  it('date une résidence dont la fiche a été modifiée sans toucher aux disponibilités après la remise à zéro', async () => {
    const at = daysAgo(20)
    await empty(res.id)
    await logReset({ ownerId, name: 'Res Cycle', slug: 'res-cycle', at })
    await logAvailabilityAction({
      action: 'accommodation.updated',
      at: daysAgo(10),
      diff: { 'typologies.t1.priceMin': { old: 400, new: 420 } },
    })

    await runBackfill()

    expect(await resetAtOf(res.id)).toEqual(at)
  })

  it('ne date pas une résidence confirmée après sa remise à zéro puis vidée', async () => {
    await empty(res.id)
    await logReset({ ownerId, name: 'Res Cycle', slug: 'res-cycle', at: daysAgo(20) })
    await logAvailabilityAction({ action: 'accommodation.availability_confirmed', at: daysAgo(10) })

    await runBackfill()

    expect(await resetAtOf(res.id)).toBeNull()
  })

  it('date une résidence dont la fiche a été enregistrée sans disponibilité après la remise à zéro', async () => {
    const at = daysAgo(20)
    await empty(res.id)
    await logReset({ ownerId, name: 'Res Cycle', slug: 'res-cycle', at })
    await logAvailabilityAction({ action: 'accommodation.availability_updated', at: daysAgo(10), diff: {} })
    await logAvailabilityAction({
      action: 'accommodation.availability_updated',
      at: daysAgo(8),
      diff: { 'typologies.t1.nbTotal': { old: 10, new: 12 } },
    })

    await runBackfill()

    expect(await resetAtOf(res.id)).toEqual(at)
  })

  it('date à partir d’une nouvelle remise à zéro survenue après une ressaisie', async () => {
    const secondReset = daysAgo(3)
    await empty(res.id)
    await logReset({ ownerId, name: 'Res Cycle', slug: 'res-cycle', at: daysAgo(50) })
    await logAvailabilityAction({
      action: 'accommodation.availability_updated',
      at: daysAgo(40),
      diff: { 'typologies.t1.nbAvailable': { old: null, new: 2 } },
    })
    await logReset({ ownerId, name: 'Res Cycle', slug: 'res-cycle', at: secondReset })

    await runBackfill()

    expect(await resetAtOf(res.id)).toEqual(secondReset)
  })

  it('reclasse correctement ce qui a bougé sous l’ancien code avant la mise en production', async () => {
    const residence = async (slug: string, nbAvailable: number | null, updatedDaysAgo?: number) => {
      const created = await createAccommodation({ slug, name: slug, ownerId, nbTotalApartments: 10 }, [
        typologyDraft('t1', { nbTotal: 10, nbAvailable }),
      ])
      if (updatedDaysAgo !== undefined) await stampAvailability(daysAgo(updatedDaysAgo), created.id)
      return created
    }
    const resetStillEmpty = await residence('videe-toujours-vide', null)
    await logReset({ ownerId, name: 'videe-toujours-vide', slug: 'videe-toujours-vide', at: daysAgo(4) })
    const resetThenRefilled = await residence('videe-puis-ressaisie', 3, 1)
    await logReset({ ownerId, name: 'videe-puis-ressaisie', slug: 'videe-puis-ressaisie', at: daysAgo(6) })
    const neverFilled = await residence('jamais-renseignee', null)
    const filledDuringWeek = await residence('renseignee-dans-la-semaine', 2, 2)
    const upToDate = await residence('a-jour', 1, 5)
    await stampAvailability(daysAgo(40))

    await runBackfill()

    expect(await resetAtOf(resetStillEmpty.id)).toBeInstanceOf(Date)
    expect(await resetAtOf(resetThenRefilled.id)).toBeNull()
    expect(await resetAtOf(neverFilled.id)).toBeNull()
    expect(await resetAtOf(filledDuringWeek.id)).toBeNull()
    expect(await resetAtOf(upToDate.id)).toBeNull()
    // À jour : ressaisie, renseignée dans la semaine, à jour ; màj irrégulière : vidée, et Res Cycle (40 jours) ; jamais : une.
    expect(await followUpRow(new Date())).toEqual({ segment: 'irregular', recent: 3, stale: 2, missing: 1 })
  })

  it('ne date pas une résidence ressaisie depuis sa remise à zéro', async () => {
    await logReset({ ownerId, name: 'Res Cycle', slug: 'res-cycle', at: daysAgo(40) })

    await runBackfill()

    expect(await resetAtOf(res.id)).toBeNull()
  })

  it('ne date pas une résidence jamais vidée, ni à partir du journal d’un autre bailleur', async () => {
    const other = await createOwner({ name: 'Autre Bailleur', slug: 'autre-bailleur' })
    await empty(res.id)
    await logReset({ ownerId: other.id, name: 'Res Cycle', slug: 'res-cycle', at: daysAgo(10) })

    await runBackfill()

    expect(await resetAtOf(res.id)).toBeNull()
    const dated = await getTestDb()
      .select({ id: accommodations.id })
      .from(accommodations)
      .where(and(eq(accommodations.ownerId, ownerId), sql`${accommodations.availabilityResetAt} is not null`))
    expect(dated).toEqual([])
  })
})
