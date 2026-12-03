import { and, count, eq, gte, lt } from 'drizzle-orm'
import { db } from '~/server/db'
import { emailSendEvents } from '~/server/db/schema/email-send-events'

export type TEmailSendKind = 'verification-resend' | 'contact-confirmation-resend' | 'availability-link-resend'

const WINDOW_MS = 60 * 60 * 1000
const LIMITS: Record<TEmailSendKind, { perEmail: number; perIp: number }> = {
  'verification-resend': { perEmail: 3, perIp: 10 },
  'contact-confirmation-resend': { perEmail: 3, perIp: 10 },
  'availability-link-resend': { perEmail: 3, perIp: 10 },
}

/**
 * Enregistre un envoi et indique s'il est autorisé : au plus N par adresse et M par IP sur une heure
 * glissante. Le refus est silencieux côté appelant, pour ne rien révéler de l'existence d'un compte.
 */
export async function tryConsumeEmailSend(kind: TEmailSendKind, email: string, ipHash: string | null): Promise<boolean> {
  const normalized = email.trim().toLowerCase()
  const since = new Date(Date.now() - WINDOW_MS)
  const { perEmail, perIp } = LIMITS[kind]

  const [byEmail] = await db
    .select({ total: count() })
    .from(emailSendEvents)
    .where(and(eq(emailSendEvents.kind, kind), eq(emailSendEvents.email, normalized), gte(emailSendEvents.createdAt, since)))
  if ((byEmail?.total ?? 0) >= perEmail) return false

  if (ipHash) {
    const [byIp] = await db
      .select({ total: count() })
      .from(emailSendEvents)
      .where(and(eq(emailSendEvents.kind, kind), eq(emailSendEvents.ipHash, ipHash), gte(emailSendEvents.createdAt, since)))
    if ((byIp?.total ?? 0) >= perIp) return false
  }

  await db.insert(emailSendEvents).values({ kind, email: normalized, ipHash })
  // La table ne sert qu'à la fenêtre courante : élaguée au fil de l'eau.
  await db.delete(emailSendEvents).where(lt(emailSendEvents.createdAt, since))
  return true
}
