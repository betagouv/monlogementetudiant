import { describe, expect, it } from 'vitest'
import { pickNextResidence } from './next-residence'

const residences = [
  { slug: 'a', upToDate: true },
  { slug: 'b', upToDate: false },
  { slug: 'c', upToDate: true },
  { slug: 'd', upToDate: false },
]

describe('pickNextResidence', () => {
  it('starts with the first residence to update', () => {
    expect(pickNextResidence(residences)).toEqual({ kind: 'residence', slug: 'b' })
  })

  it('stays on the saved residence while it is incomplete', () => {
    expect(pickNextResidence(residences, 'b')).toEqual({ kind: 'residence', slug: 'b' })
  })

  it('moves to the next residence to update once the saved one is complete', () => {
    expect(pickNextResidence(residences, 'c')).toEqual({ kind: 'residence', slug: 'd' })
  })

  it('skips an incomplete residence on request', () => {
    expect(pickNextResidence(residences, 'b', true)).toEqual({ kind: 'residence', slug: 'd' })
  })

  it('wraps around to earlier residences', () => {
    expect(pickNextResidence(residences, 'd', true)).toEqual({ kind: 'residence', slug: 'b' })
  })

  it('returns to the list when nothing else is left', () => {
    expect(pickNextResidence([{ slug: 'a', upToDate: false }], 'a', true)).toEqual({ kind: 'list' })
    expect(pickNextResidence([{ slug: 'a', upToDate: true }], 'a')).toEqual({ kind: 'list' })
    expect(pickNextResidence([])).toEqual({ kind: 'list' })
  })

  it('ignores an unknown slug', () => {
    expect(pickNextResidence(residences, 'zzz')).toEqual({ kind: 'residence', slug: 'b' })
  })
})
