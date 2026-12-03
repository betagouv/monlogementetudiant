import { afterEach, describe, expect, it, vi } from 'vitest'
import { ZSnapshotDate } from '../capture-availability-snapshot'

describe('ZSnapshotDate', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('accepte une date passée ou du jour au format AAAA-MM-JJ', () => {
    vi.useFakeTimers({ now: new Date('2026-12-08T10:00:00Z') })

    expect(ZSnapshotDate.safeParse('2026-12-01').success).toBe(true)
    expect(ZSnapshotDate.safeParse('2026-12-08').success).toBe(true)
  })

  it('refuse une date dans le futur', () => {
    vi.useFakeTimers({ now: new Date('2026-12-08T10:00:00Z') })

    const result = ZSnapshotDate.safeParse('2026-12-09')
    expect(result.success).toBe(false)
    expect(result.error?.issues[0]?.message).toBe('La date du relevé ne peut pas être dans le futur')
  })

  it.each(['01/12/2026', '2026-12', '2026-02-30', ''])('refuse une date mal formée : %s', (value) => {
    const result = ZSnapshotDate.safeParse(value)
    expect(result.success).toBe(false)
    expect(result.error?.issues[0]?.message).toBe('La date du relevé doit être au format AAAA-MM-JJ')
  })
})
