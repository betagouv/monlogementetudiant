import { eq } from 'drizzle-orm'
import { describe, expect, it, vi } from 'vitest'
import { trackingEvents, trackingRateLimits } from '~/server/db/schema'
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
