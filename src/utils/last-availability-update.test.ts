import { describe, expect, it } from 'vitest'
import { getDisplayedUpdateDate } from '~/utils/last-availability-update'

const typology = (availabilityUpdatedAt: string | null) => ({
  priceMin: null,
  priceMax: null,
  superficieMin: null,
  superficieMax: null,
  nbTotal: 12,
  nbAvailable: availabilityUpdatedAt ? 1 : null,
  colocation: false,
  availabilityUpdatedAt,
})

describe('getDisplayedUpdateDate', () => {
  const updatedAt = new Date('2026-11-16T13:08:19Z')

  it('privilégie la dernière mise à jour des disponibilités', () => {
    const typologies = { t1: typology('2026-09-29T14:57:07Z'), t2: typology('2026-08-01T10:00:00Z') }
    expect(getDisplayedUpdateDate(typologies, updatedAt)).toEqual(new Date('2026-09-29T14:57:07Z'))
  })

  it('retombe sur la date de la résidence sans disponibilité horodatée', () => {
    expect(getDisplayedUpdateDate({ t1: typology(null) }, updatedAt)).toEqual(updatedAt)
    expect(getDisplayedUpdateDate({}, '2026-11-16T13:08:19Z')).toEqual(updatedAt)
  })

  it("ne renvoie rien quand aucune date n'est connue", () => {
    expect(getDisplayedUpdateDate({ t1: typology(null) }, null)).toBeNull()
  })
})
