import { createHmac, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { deriveSecret } from '~/server/utils/derived-secret'
import { DAY_MS } from '~/utils/time'

const PURPOSE = 'contact-deactivation-reason'
const TOKEN_TTL_MS = 30 * DAY_MS

const ZPayload = z.object({
  purpose: z.literal(PURPOSE),
  ownerId: z.number().int().positive(),
  userId: z.string().min(1),
  deactivatedAt: z.number().int().positive(),
  exp: z.number(),
})

export type TContactDeactivationGrant = { ownerId: number; userId: string; deactivatedAt: Date }

const sign = (payload: string) =>
  createHmac('sha256', deriveSecret('contact-deactivation-reason-token')).update(`${PURPOSE}:${payload}`).digest('base64url')

export const createContactDeactivationReasonToken = ({ ownerId, userId, deactivatedAt }: TContactDeactivationGrant): string => {
  const payload = Buffer.from(
    JSON.stringify({ purpose: PURPOSE, ownerId, userId, deactivatedAt: deactivatedAt.getTime(), exp: Date.now() + TOKEN_TTL_MS }),
  ).toString('base64url')
  return `${payload}.${sign(payload)}`
}

export const verifyContactDeactivationReasonToken = (token: string): TContactDeactivationGrant | null => {
  const [payload, signature, ...rest] = token.split('.')
  if (!payload || !signature || rest.length > 0) return null

  const expected = Buffer.from(sign(payload))
  const received = Buffer.from(signature)
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) return null

  let decoded: unknown
  try {
    decoded = JSON.parse(Buffer.from(payload, 'base64url').toString())
  } catch {
    return null
  }
  const parsed = ZPayload.safeParse(decoded)
  if (!parsed.success || parsed.data.exp < Date.now()) return null
  return { ownerId: parsed.data.ownerId, userId: parsed.data.userId, deactivatedAt: new Date(parsed.data.deactivatedAt) }
}
