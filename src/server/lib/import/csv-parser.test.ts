import { describe, expect, it } from 'vitest'
import { toDecimal, toUrl } from './csv-parser'

describe('toDecimal', () => {
  it.each([
    ['29,7', 29.7],
    ['29.7', 29.7],
    ['18 m²', 18],
    ['18,5m2', 18.5],
  ])('lit la superficie %j comme %d', (input, expected) => {
    expect(toDecimal(input)).toBe(expected)
  })

  it.each([[undefined], [''], ['0'], ['abc']])('ignore %j', (input) => {
    expect(toDecimal(input)).toBeNull()
  })
})

describe('toUrl', () => {
  it('complète une adresse sans schéma et garde http(s)', () => {
    expect(toUrl('www.residence.fr')).toBe('https://www.residence.fr')
    expect(toUrl('residence.fr:8080/page')).toBe('https://residence.fr:8080/page')
    expect(toUrl('http://residence.fr')).toBe('http://residence.fr')
  })

  it('refuse les autres schémas', () => {
    expect(toUrl('javascript://%0aalert(1)')).toBeNull()
    expect(toUrl('javascript:alert(1)')).toBeNull()
    expect(toUrl('data:text/html,x')).toBeNull()
  })
})
