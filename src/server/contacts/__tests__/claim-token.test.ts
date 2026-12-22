import { afterEach, describe, expect, it, vi } from 'vitest'
import { createClaimToken, verifyClaimToken } from '~/server/contacts/claim-token'
import { DAY_MS } from '~/utils/time'

const ID = '0b0f8f0e-6f0e-4b43-9f0c-0d6c1d0f6a11'

describe('jeton outcome', () => {
  afterEach(() => vi.useRealTimers())

  it("se vérifie avec l'usage outcome", () => {
    expect(verifyClaimToken(createClaimToken(ID, 'outcome'), 'outcome')).toBe(ID)
  })

  it('est refusé pour un autre usage', () => {
    const token = createClaimToken(ID, 'outcome')
    expect(verifyClaimToken(token, 'claim')).toBeNull()
    expect(verifyClaimToken(token, 'confirm')).toBeNull()
  })

  it("refuse un jeton d'un autre usage", () => {
    expect(verifyClaimToken(createClaimToken(ID, 'confirm'), 'outcome')).toBeNull()
    expect(verifyClaimToken(createClaimToken(ID, 'claim'), 'outcome')).toBeNull()
  })

  it('reste valide 30 jours', () => {
    vi.useFakeTimers()
    const token = createClaimToken(ID, 'outcome')
    vi.advanceTimersByTime(29 * DAY_MS)
    expect(verifyClaimToken(token, 'outcome')).toBe(ID)
    vi.advanceTimersByTime(2 * DAY_MS)
    expect(verifyClaimToken(token, 'outcome')).toBeNull()
  })

  it('refuse un jeton altéré', () => {
    const [payload, signature] = createClaimToken(ID, 'outcome').split('.')
    const forged = Buffer.from(JSON.stringify({ id: 'autre', purpose: 'outcome', exp: Date.now() + DAY_MS })).toString('base64url')
    expect(verifyClaimToken(`${forged}.${signature}`, 'outcome')).toBeNull()
    expect(verifyClaimToken(`${payload}.x${signature}`, 'outcome')).toBeNull()
  })
})
