import { eq } from 'drizzle-orm'
import { describe, expect, it, vi } from 'vitest'
import { accommodationAddresses, cities, trackingEvents, trackingRateLimits } from '~/server/db/schema'
import { isTrackingThrottled, MAX_TRACKING_EVENTS_PER_IP_PER_HOUR } from '~/server/services/tracking-event-logger'
import { createAccommodation } from './fixtures/factories'
import './helpers/setup-integration'
import { caller } from './helpers/test-caller'
import { getTestDb } from './helpers/test-db'

vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined, set: () => undefined }),
}))

describe('tracking.logAccommodationView', () => {
  it("n'enregistre aucun referer, même si un client en envoie un", async () => {
    const accommodation = await createAccommodation({ slug: 'res-tracking' })

    await caller.tracking.logAccommodationView({
      accommodationId: accommodation.id,
      // Champ absent du schéma d'entrée : ignoré.
      ...({ referer: 'A'.repeat(100_000) } as object),
    })

    const [event] = await getTestDb().select().from(trackingEvents).where(eq(trackingEvents.accommodationId, accommodation.id))
    expect(event).toBeDefined()
    expect(event!.metadata).toBeNull()
  })
})

vi.mock('~/server/services/tracking-session', () => ({
  getOrCreateTrackingSessionId: async () => 'session-test',
}))

const socialHousingClicks = () =>
  getTestDb().select().from(trackingEvents).where(eq(trackingEvents.type, 'accommodation.social_housing_click'))

describe('tracking.logSocialHousingClick', () => {
  it('rattache le clic à la résidence, au gestionnaire, à la ville et au département', async () => {
    const accommodation = await createAccommodation({ slug: 'res-social', socialHousingRequired: true })
    const [address] = await getTestDb()
      .select({ cityId: accommodationAddresses.cityId, departmentId: cities.departmentId })
      .from(accommodationAddresses)
      .innerJoin(cities, eq(cities.id, accommodationAddresses.cityId))
      .where(eq(accommodationAddresses.accommodationId, accommodation.id))

    await caller.tracking.logSocialHousingClick({ accommodationSlug: 'res-social' })

    const events = await socialHousingClicks()
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({
      accommodationId: accommodation.id,
      ownerId: accommodation.ownerId,
      cityId: address!.cityId,
      departmentId: address!.departmentId,
      sessionId: 'session-test',
    })
    expect(address!.departmentId).toEqual(expect.any(Number))
  })

  it('compte le clic sans département quand la résidence n’a pas d’adresse principale', async () => {
    const accommodation = await createAccommodation({ slug: 'res-sans-adresse', socialHousingRequired: true })
    await getTestDb().delete(accommodationAddresses).where(eq(accommodationAddresses.accommodationId, accommodation.id))

    await caller.tracking.logSocialHousingClick({ accommodationSlug: 'res-sans-adresse' })

    const events = await socialHousingClicks()
    expect(events).toHaveLength(1)
    expect(events[0]).toMatchObject({ accommodationId: accommodation.id, cityId: null, departmentId: null })
  })

  it('ignore une résidence non publiée ou un slug inconnu', async () => {
    await createAccommodation({ slug: 'res-brouillon', published: false, socialHousingRequired: true })

    await caller.tracking.logSocialHousingClick({ accommodationSlug: 'res-brouillon' })
    await caller.tracking.logSocialHousingClick({ accommodationSlug: 'inconnu' })

    expect(await socialHousingClicks()).toHaveLength(0)
  })

  it('ne compte qu’une fois deux clics de la même session en moins de 60 s', async () => {
    await createAccommodation({ slug: 'res-double-clic', socialHousingRequired: true })

    await caller.tracking.logSocialHousingClick({ accommodationSlug: 'res-double-clic' })
    await caller.tracking.logSocialHousingClick({ accommodationSlug: 'res-double-clic' })

    expect(await socialHousingClicks()).toHaveLength(1)
  })
})

describe('isTrackingThrottled', () => {
  it('laisse passer jusqu’au plafond horaire, puis ignore les événements de cette IP', async () => {
    await getTestDb()
      .insert(trackingRateLimits)
      .values({
        ipHash: 'ip-a',
        windowStart: new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000),
        count: MAX_TRACKING_EVENTS_PER_IP_PER_HOUR - 1,
      })

    expect(await isTrackingThrottled('ip-a')).toBe(false)
    expect(await isTrackingThrottled('ip-a')).toBe(true)
    expect(await isTrackingThrottled('ip-b')).toBe(false)
  })

  it('repart de zéro à l’heure suivante', async () => {
    await getTestDb()
      .insert(trackingRateLimits)
      .values({ ipHash: 'ip-a', windowStart: new Date(Date.now() - 2 * 3_600_000), count: MAX_TRACKING_EVENTS_PER_IP_PER_HOUR * 2 })

    expect(await isTrackingThrottled('ip-a')).toBe(false)
  })

  it('ne plafonne pas les appels sans IP connue', async () => {
    expect(await isTrackingThrottled(null)).toBe(false)
  })
})
