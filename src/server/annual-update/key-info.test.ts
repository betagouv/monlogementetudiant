import { describe, expect, it } from 'vitest'
import { getMissingKeyInfo, type KeyInfoInput } from './key-info'

const complete: KeyInfoInput = {
  residenceType: 'residence-universitaire-conventionnee',
  targetAudience: 'etudiants',
  nbAccessibleApartments: 0,
  socialHousingRequired: false,
  scholarshipHoldersPriority: true,
  imagesUrls: ['https://example.com/a.jpg'],
  typologies: [{ superficieMin: 18, superficieMax: 22 }],
}

describe('getMissingKeyInfo', () => {
  it('ne signale rien sur une fiche complète, y compris avec 0 logement PMR et des réponses « non »', () => {
    expect(getMissingKeyInfo(complete)).toEqual([])
  })

  it('liste chaque info clé manquante', () => {
    expect(
      getMissingKeyInfo({
        residenceType: ' ',
        targetAudience: null,
        nbAccessibleApartments: null,
        socialHousingRequired: null,
        scholarshipHoldersPriority: null,
        imagesUrls: null,
        typologies: [],
      }),
    ).toEqual(['surfaces', 'residenceType', 'targetAudience', 'accessibleApartments', 'socialHousing', 'scholarshipPriority', 'photos'])
  })

  it('exige les surfaces de toutes les typologies', () => {
    expect(
      getMissingKeyInfo({
        ...complete,
        typologies: [
          { superficieMin: 18, superficieMax: 22 },
          { superficieMin: null, superficieMax: 30 },
        ],
      }),
    ).toEqual(['surfaces'])
  })
})
