import { createHmac, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { env } from '~/server/env'
import { deriveSecret } from '~/server/utils/derived-secret'
import { DAY_MS } from '~/utils/time'

/**
 * Jeton glissé dans les e-mails de disponibilités pour « Rien n'a changé » sans connexion.
 *
 * Il ne vaut ni session ni connexion : il n'ouvre que la confirmation des disponibilités du
 * destinataire, dans son périmètre recalculé au clic, et seulement pour les valeurs inchangées
 * depuis l'envoi (`issuedAt`). Il n'est pas à usage unique : l'action est idempotente.
 */
const PURPOSE = 'availability-confirm'
const TOKEN_TTL_MS = 35 * DAY_MS

const ZPayload = z.object({
  purpose: z.literal(PURPOSE),
  userId: z.string().min(1),
  ownerId: z.number().int().positive(),
  onlyWarned: z.boolean(),
  iat: z.number(),
  exp: z.number(),
})

export type TAvailabilityConfirmGrant = { userId: string; ownerId: number; onlyWarned: boolean; issuedAt: Date }

export type TAvailabilityConfirmTokenResult = { ok: true; grant: TAvailabilityConfirmGrant } | { ok: false; reason: 'invalid' | 'expired' }

const sign = (payload: string, key: Buffer | string = deriveSecret('availability-confirm-token')) =>
  createHmac('sha256', key).update(`${PURPOSE}:${payload}`).digest('base64url')

/**
 * Signature sous l'ancienne clé (`AUTH_SECRET` brut), encore acceptée pour les e-mails envoyés avant
 * la séparation des clés. À retirer 35 jours (durée de vie des jetons) après la mise en production.
 */
const signLegacy = (payload: string) => sign(payload, env.AUTH_SECRET)

const matches = (expected: string, received: Buffer) => {
  const expectedBuffer = Buffer.from(expected)
  return expectedBuffer.length === received.length && timingSafeEqual(expectedBuffer, received)
}

export const createAvailabilityConfirmToken = (
  { userId, ownerId, onlyWarned }: Omit<TAvailabilityConfirmGrant, 'issuedAt'>,
  issuedAt: Date,
): string => {
  const iat = issuedAt.getTime()
  const payload = Buffer.from(JSON.stringify({ purpose: PURPOSE, userId, ownerId, onlyWarned, iat, exp: iat + TOKEN_TTL_MS })).toString(
    'base64url',
  )
  return `${payload}.${sign(payload)}`
}

export const verifyAvailabilityConfirmToken = (token: string, now = new Date()): TAvailabilityConfirmTokenResult => {
  const [payload, signature, ...rest] = token.split('.')
  if (!payload || !signature || rest.length > 0) return { ok: false, reason: 'invalid' }

  const received = Buffer.from(signature)
  if (!matches(sign(payload), received) && !matches(signLegacy(payload), received)) return { ok: false, reason: 'invalid' }

  let decoded: unknown
  try {
    decoded = JSON.parse(Buffer.from(payload, 'base64url').toString())
  } catch {
    return { ok: false, reason: 'invalid' }
  }
  const parsed = ZPayload.safeParse(decoded)
  if (!parsed.success) return { ok: false, reason: 'invalid' }
  if (parsed.data.exp < now.getTime()) return { ok: false, reason: 'expired' }

  const { userId, ownerId, onlyWarned, iat } = parsed.data
  return { ok: true, grant: { userId, ownerId, onlyWarned, issuedAt: new Date(iat) } }
}
