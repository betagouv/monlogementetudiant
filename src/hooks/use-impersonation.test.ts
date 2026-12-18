import { describe, expect, it } from 'vitest'
import { isInternalPath } from '~/hooks/use-impersonation'

describe('isInternalPath', () => {
  it.each(['/administration/comptes-gestionnaires', '/bailleur/residences?page=2', '/'])('accepte le chemin interne %s', (url) => {
    expect(isInternalPath(url)).toBe(true)
  })

  it.each([null, '', 'https://exemple.org', '//exemple.org', '/\\exemple.org', 'javascript:alert(1)'])('refuse %s', (url) => {
    expect(isInternalPath(url)).toBe(false)
  })
})
