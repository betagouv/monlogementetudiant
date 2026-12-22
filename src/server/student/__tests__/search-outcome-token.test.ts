import { afterEach, describe, expect, it, vi } from 'vitest'
import { ESearchOutcomeSource } from '~/enums/search-outcome'
import { createClaimToken } from '~/server/contacts/claim-token'
import { createSearchOutcomeToken, verifySearchOutcomeToken } from '~/server/student/search-outcome-token'
import { DAY_MS } from '~/utils/time'

describe('jeton de réponse sur la recherche', () => {
  afterEach(() => vi.useRealTimers())

  it("restitue l'étudiant et l'e-mail d'origine", () => {
    const token = createSearchOutcomeToken('user-1', ESearchOutcomeSource.DEACTIVATION)
    expect(verifySearchOutcomeToken(token)).toEqual({ userId: 'user-1', source: ESearchOutcomeSource.DEACTIVATION })
  })

  it('refuse un jeton altéré, tronqué ou vide', () => {
    const token = createSearchOutcomeToken('user-1', ESearchOutcomeSource.EXPIRY_REMINDER)
    expect(verifySearchOutcomeToken(`${token}x`)).toBeNull()
    expect(verifySearchOutcomeToken(token.split('.')[0] ?? '')).toBeNull()
    expect(verifySearchOutcomeToken('')).toBeNull()
  })

  it('refuse un jeton signé pour un autre usage', () => {
    expect(verifySearchOutcomeToken(createClaimToken('user-1', 'outcome'))).toBeNull()
  })

  it('reste valide 30 jours', () => {
    vi.useFakeTimers()
    const token = createSearchOutcomeToken('user-1', ESearchOutcomeSource.EXPIRY_REMINDER)
    vi.advanceTimersByTime(29 * DAY_MS)
    expect(verifySearchOutcomeToken(token)).not.toBeNull()
    vi.advanceTimersByTime(2 * DAY_MS)
    expect(verifySearchOutcomeToken(token)).toBeNull()
  })
})
