import { createHmac, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { ESearchOutcomeSource } from '~/enums/search-outcome'
import { deriveSecret } from '~/server/utils/derived-secret'
import { DAY_MS } from '~/utils/time'

const PURPOSE = 'search-outcome'
const TOKEN_TTL_MS = 30 * DAY_MS

const ZPayload = z.object({
  purpose: z.literal(PURPOSE),
  userId: z.string().min(1),
  source: z.enum(ESearchOutcomeSource),
  exp: z.number(),
})

export type TSearchOutcomeGrant = { userId: string; source: ESearchOutcomeSource }

const sign = (payload: string) =>
  createHmac('sha256', deriveSecret('search-outcome-token')).update(`${PURPOSE}:${payload}`).digest('base64url')

export const createSearchOutcomeToken = (userId: string, source: ESearchOutcomeSource): string => {
  const payload = Buffer.from(JSON.stringify({ purpose: PURPOSE, userId, source, exp: Date.now() + TOKEN_TTL_MS })).toString('base64url')
  return `${payload}.${sign(payload)}`
}

export const verifySearchOutcomeToken = (token: string): TSearchOutcomeGrant | null => {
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
  return { userId: parsed.data.userId, source: parsed.data.source }
}
