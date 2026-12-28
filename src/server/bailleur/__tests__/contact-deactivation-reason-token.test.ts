import { afterEach, describe, expect, it, vi } from 'vitest'
import { ESearchOutcomeSource } from '~/enums/search-outcome'
import {
  createContactDeactivationReasonToken,
  verifyContactDeactivationReasonToken,
} from '~/server/bailleur/contact-deactivation-reason-token'
import { createSearchOutcomeToken } from '~/server/student/search-outcome-token'
import { DAY_MS } from '~/utils/time'

const GRANT = { ownerId: 12, userId: 'admin-1', deactivatedAt: new Date('2026-12-01T10:00:00Z') }

describe('jeton de motif de désactivation du parcours contact', () => {
  afterEach(() => vi.useRealTimers())

  it('restitue le bailleur, le destinataire et la désactivation', () => {
    expect(verifyContactDeactivationReasonToken(createContactDeactivationReasonToken(GRANT))).toEqual(GRANT)
  })

  it('refuse un jeton altéré, tronqué ou vide', () => {
    const token = createContactDeactivationReasonToken(GRANT)
    expect(verifyContactDeactivationReasonToken(`${token}x`)).toBeNull()
    expect(verifyContactDeactivationReasonToken(token.split('.')[0] ?? '')).toBeNull()
    expect(verifyContactDeactivationReasonToken('')).toBeNull()
  })

  it('refuse un jeton signé pour un autre usage', () => {
    expect(verifyContactDeactivationReasonToken(createSearchOutcomeToken('admin-1', ESearchOutcomeSource.DEACTIVATION))).toBeNull()
  })

  it('reste valide 30 jours', () => {
    vi.useFakeTimers()
    const token = createContactDeactivationReasonToken(GRANT)
    vi.advanceTimersByTime(29 * DAY_MS)
    expect(verifyContactDeactivationReasonToken(token)).not.toBeNull()
    vi.advanceTimersByTime(2 * DAY_MS)
    expect(verifyContactDeactivationReasonToken(token)).toBeNull()
  })
})
