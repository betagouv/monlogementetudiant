import { describe, expect, it } from 'vitest'
import { buildStudentRelaunchLinks } from '~/utils/student-relaunch-links'

describe('buildStudentRelaunchLinks', () => {
  it('cible la recherche et le formulaire d’alerte de la ville', () => {
    expect(buildStudentRelaunchLinks('https://mle.test', 'la-rochelle')).toEqual({
      searchUrl: 'https://mle.test/trouver-un-logement-etudiant/ville/la-rochelle',
      alertUrl: 'https://mle.test/mon-espace/alertes?ville=la-rochelle',
    })
  })

  it('encode le slug', () => {
    expect(buildStudentRelaunchLinks('https://mle.test', 'a b&c').alertUrl).toBe('https://mle.test/mon-espace/alertes?ville=a%20b%26c')
  })

  it.each([null, undefined, ''])('retombe sur les pages génériques sans ville (%s)', (slug) => {
    expect(buildStudentRelaunchLinks('https://mle.test', slug)).toEqual({
      searchUrl: 'https://mle.test/trouver-un-logement-etudiant',
      alertUrl: 'https://mle.test/mon-espace/alertes',
    })
  })
})
