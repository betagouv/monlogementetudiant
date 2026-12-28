import { createRemoteJWKSet, jwtVerify } from 'jose'
import { z } from 'zod'
import { env } from '~/server/env'

export const PROCONNECT_PROVIDER_ID = 'proconnect'

const PROCONNECT_SIGNING_ALGORITHMS = ['ES256', 'RS256']
const PROCONNECT_USERINFO_TIMEOUT_MS = 10_000

const ZProConnectUserInfo = z.object({
  sub: z.string().min(1),
  email: z.email().transform((email) => email.toLowerCase()),
  given_name: z.string().optional(),
  usual_name: z.string().optional(),
})

type TProConnectUserInfo = z.infer<typeof ZProConnectUserInfo>

export type TProConnectConfig = { clientId: string; clientSecret: string; issuer: string }

export function getProConnectConfig(): TProConnectConfig | null {
  const { PROCONNECT_CLIENT_ID: clientId, PROCONNECT_CLIENT_SECRET: clientSecret, PROCONNECT_ISSUER: issuer } = env
  if (!clientId || !clientSecret || !issuer) return null
  return { clientId, clientSecret, issuer: issuer.replace(/\/$/, '') }
}

const jwksByIssuer = new Map<string, ReturnType<typeof createRemoteJWKSet>>()

function getJwks(issuer: string) {
  let jwks = jwksByIssuer.get(issuer)
  if (!jwks) {
    jwks = createRemoteJWKSet(new URL(`${issuer}/jwks`))
    jwksByIssuer.set(issuer, jwks)
  }
  return jwks
}

/** ProConnect répond sur `userinfo` par un JWT signé, et non par du JSON. */
export async function fetchProConnectUserInfo(config: TProConnectConfig, accessToken: string): Promise<TProConnectUserInfo | null> {
  const response = await fetch(`${config.issuer}/userinfo`, {
    headers: { Authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(PROCONNECT_USERINFO_TIMEOUT_MS),
    cache: 'no-store',
  })
  if (!response.ok) throw new Error(`ProConnect userinfo failed: ${response.status}`)

  const { payload } = await jwtVerify(await response.text(), getJwks(config.issuer), {
    algorithms: PROCONNECT_SIGNING_ALGORITHMS,
    audience: config.clientId,
    issuer: config.issuer,
  })

  const result = ZProConnectUserInfo.safeParse(payload)
  return result.success ? result.data : null
}
