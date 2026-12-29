import { and, eq, gte, lt, sql } from 'drizzle-orm'
import { db } from '~/server/db'
import { accommodationAddresses } from '~/server/db/schema/accommodation-addresses'
import { accommodations } from '~/server/db/schema/accommodations'
import { trackingEvents } from '~/server/db/schema/tracking-events'
import { trackingRateLimits } from '~/server/db/schema/tracking-rate-limits'

export type TrackingEventType =
  | 'search.city'
  | 'search.department'
  | 'accommodation.viewed'
  | 'accommodation.consult_offer'
  | 'owner.landing_click'
  | 'accommodation.social_housing_click'

type LogTrackingEventParams = {
  type: TrackingEventType
  cityId?: number
  departmentId?: number
  accommodationId?: number
  ownerId?: number
  userId?: string
  sessionId?: string
  metadata?: Record<string, unknown>
  /**
   * If set, skip insert when an event of the same type for the same target
   * already exists for this sessionId within the last `dedupeSeconds` seconds.
   */
  dedupeSeconds?: number
}

export async function logTrackingEvent({ dedupeSeconds, ...values }: LogTrackingEventParams) {
  try {
    if (dedupeSeconds && values.sessionId) {
      const since = new Date(Date.now() - dedupeSeconds * 1000)
      const conditions = [
        eq(trackingEvents.type, values.type),
        eq(trackingEvents.sessionId, values.sessionId),
        gte(trackingEvents.createdAt, since),
      ]
      if (values.accommodationId !== undefined) conditions.push(eq(trackingEvents.accommodationId, values.accommodationId))
      else if (values.cityId !== undefined) conditions.push(eq(trackingEvents.cityId, values.cityId))
      else if (values.departmentId !== undefined) conditions.push(eq(trackingEvents.departmentId, values.departmentId))

      const [existing] = await db
        .select({ id: trackingEvents.id })
        .from(trackingEvents)
        .where(and(...conditions))
        .limit(1)
      if (existing) return
    }

    await db.insert(trackingEvents).values(values)
  } catch (err) {
    console.error('[tracking-event-logger] insert failed', { type: values.type, err })
  }
}

/**
 * Plafond d'événements de suivi par IP et par heure. Large à dessein : derrière le Wi-Fi d'un campus,
 * des centaines d'étudiants partagent la même IP. Il borne un script, pas un usage réel.
 */
export const MAX_TRACKING_EVENTS_PER_IP_PER_HOUR = 1000

/**
 * Compte l'événement pour cette IP et indique si le plafond horaire est dépassé. Compteur atomique
 * (un UPSERT), donc tenu sur tous les containers. Sans IP connue (appel serveur), pas de plafond.
 */
export async function isTrackingThrottled(ipHash: string | null): Promise<boolean> {
  if (!ipHash) return false
  try {
    const window = sql`date_trunc('hour', now())`
    const [row] = await db
      .insert(trackingRateLimits)
      .values({ ipHash, windowStart: window, count: 1 })
      .onConflictDoUpdate({
        target: trackingRateLimits.ipHash,
        set: {
          count: sql`case when ${trackingRateLimits.windowStart} = excluded.window_start then ${trackingRateLimits.count} + 1 else 1 end`,
          windowStart: sql`excluded.window_start`,
        },
      })
      .returning({ count: trackingRateLimits.count })
    // Élagage occasionnel des IP inactives : la table ne garde que les fenêtres récentes.
    if (Math.random() < 0.01) {
      await db.delete(trackingRateLimits).where(lt(trackingRateLimits.windowStart, sql`now() - interval '1 day'`))
    }
    return (row?.count ?? 0) > MAX_TRACKING_EVENTS_PER_IP_PER_HOUR
  } catch (err) {
    // Le suivi est accessoire : en cas d'erreur, on laisse passer plutôt que de bloquer.
    console.error('[tracking-event-logger] rate limit failed', err)
    return false
  }
}

export const TRACKING_DEDUPE = {
  SEARCH_SECONDS: 60,
  VIEW_SECONDS: 60 * 60 * 24,
  CONSULT_OFFER_SECONDS: 60,
} as const

/**
 * Helper to log an accommodation page view. Resolves ownerId/cityId from the
 * accommodation row, applies a 24h dedup window per (sessionId, accommodationId).
 * Pass the accommodation id (preferred) or the slug.
 */
export async function logAccommodationView(params: {
  accommodationId?: number
  accommodationSlug?: string
  userId?: string
  sessionId?: string
  metadata?: Record<string, unknown>
}) {
  try {
    const where = params.accommodationId
      ? eq(accommodations.id, params.accommodationId)
      : params.accommodationSlug
        ? eq(accommodations.slug, params.accommodationSlug)
        : null
    if (!where) return

    const [accom] = await db
      .select({
        id: accommodations.id,
        ownerId: accommodations.ownerId,
        cityId: accommodationAddresses.cityId,
      })
      .from(accommodations)
      .leftJoin(
        accommodationAddresses,
        and(eq(accommodationAddresses.accommodationId, accommodations.id), eq(accommodationAddresses.isMain, true)),
      )
      .where(and(where, eq(accommodations.published, true)))
      .limit(1)
    if (!accom) return

    await logTrackingEvent({
      type: 'accommodation.viewed',
      accommodationId: accom.id,
      ownerId: accom.ownerId ?? undefined,
      cityId: accom.cityId ?? undefined,
      userId: params.userId,
      sessionId: params.sessionId,
      metadata: params.metadata,
      dedupeSeconds: TRACKING_DEDUPE.VIEW_SECONDS,
    })
  } catch (err) {
    console.error('[tracking-event-logger] logAccommodationView failed', err)
  }
}
