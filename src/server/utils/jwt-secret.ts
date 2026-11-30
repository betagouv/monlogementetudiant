import { deriveSecret } from '~/server/utils/derived-secret'

export function getJwtSecret(): Uint8Array {
  return new Uint8Array(deriveSecret('jwt'))
}
