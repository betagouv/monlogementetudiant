import { describe, expect, it } from 'vitest'
import { deriveSecret } from './derived-secret'

describe('deriveSecret', () => {
  it('donne une clé distincte par usage, et distincte du secret maître', () => {
    const keys = (['contact-claim-token', 'availability-confirm-token', 'jwt', 'ip-hash'] as const).map((purpose) =>
      deriveSecret(purpose).toString('hex'),
    )
    expect(new Set(keys).size).toBe(keys.length)
    expect(keys).not.toContain(Buffer.from(process.env.AUTH_SECRET!).toString('hex'))
  })

  it('est stable d’un appel à l’autre', () => {
    expect(deriveSecret('jwt').equals(deriveSecret('jwt'))).toBe(true)
  })
})
