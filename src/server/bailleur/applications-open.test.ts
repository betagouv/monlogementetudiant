import { describe, expect, it } from 'vitest'
import { acceptsContactRequests, receptionState, type TReceptionState } from './applications-open'

describe('acceptsContactRequests', () => {
  it.each([
    [3, false, true],
    [3, null, true],
    [3, true, true],
    [0, true, true],
    [0, false, false],
    [0, null, false],
    [null, true, true],
    [null, false, false],
    [null, null, false],
  ])('dispos=%s, liste d’attente=%s → %s', (nbAvailableApartments, acceptWaitingList, expected) => {
    expect(acceptsContactRequests({ nbAvailableApartments, acceptWaitingList })).toBe(expected)
  })
})

describe('receptionState', () => {
  const suspendedAt = new Date('2026-12-01T00:00:00Z')

  it.each<[boolean, boolean, Date | null, TReceptionState]>([
    [false, true, null, 'unpublished'],
    [false, false, suspendedAt, 'unpublished'],
    [true, false, suspendedAt, 'excluded'],
    [true, false, null, 'excluded'],
    [true, true, suspendedAt, 'suspended'],
    [true, true, null, 'open'],
  ])('publiée=%s, dans la liste=%s, suspendue=%s → %s', (published, acceptsApplications, applicationsSuspendedAt, expected) => {
    expect(receptionState({ published, acceptsApplications, applicationsSuspendedAt })).toBe(expected)
  })
})
