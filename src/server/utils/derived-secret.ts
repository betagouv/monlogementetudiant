import { createHmac } from 'node:crypto'
import { env } from '~/server/env'

/**
 * Usages de `AUTH_SECRET` hors Better Auth. Chacun signe avec sa propre clé, dérivée du secret
 * maître : un MAC obtenu pour un usage (empreinte d'IP, jeton de confirmation…) ne vaut jamais
 * signature pour un autre, en particulier pour un JWT HS256 qui a exactement le même format.
 */
export type TSecretPurpose =
  | 'contact-claim-token'
  | 'availability-confirm-token'
  | 'search-outcome-token'
  | 'contact-deactivation-reason-token'
  | 'jwt'
  | 'ip-hash'

const cache = new Map<TSecretPurpose, Buffer>()

export function deriveSecret(purpose: TSecretPurpose): Buffer {
  let key = cache.get(purpose)
  if (!key) {
    key = createHmac('sha256', env.AUTH_SECRET).update(`monlogementetudiant:${purpose}`).digest()
    cache.set(purpose, key)
  }
  return key
}
