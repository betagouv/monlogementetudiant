import { describe, expect, it } from 'vitest'
import { createZUpdateResidenceForm, ZUpdateResidence } from './update-residence'

describe('ZUpdateResidence — logements adaptés PMR et en colocation', () => {
  it.each(['nbAccessibleApartments', 'nbColivingApartments'] as const)('accepte %s non renseigné (null)', (field) => {
    expect(ZUpdateResidence.safeParse({ [field]: null }).success).toBe(true)
  })

  it.each([
    ['nbAccessibleApartments', 'Le nombre de logements adaptés PMR doit être un entier positif'],
    ['nbColivingApartments', 'Le nombre de logements en colocation doit être un entier positif'],
  ] as const)('rejette une valeur négative ou décimale pour %s avec un message', (field, message) => {
    for (const value of [-1, 1.5]) {
      const result = ZUpdateResidence.safeParse({ [field]: value })
      expect(result.success).toBe(false)
      expect(result.error?.issues[0]?.message).toBe(message)
    }
  })
})

describe('createZUpdateResidenceForm — disponibilité obligatoire quand le total est renseigné', () => {
  const schema = createZUpdateResidenceForm()
  const typology = (fields: Record<string, unknown>) => ({ type: 't1', colocation: false, ...fields })

  it('rejette une typologie avec un total et sans disponibilité, sur le champ de la disponibilité', () => {
    const result = schema.safeParse({ typologies: [typology({ nbTotal: 10, nbAvailable: null })] })

    expect(result.success).toBe(false)
    expect(result.error?.issues).toEqual([
      expect.objectContaining({
        message: 'Veuillez renseigner le nombre de logements disponibles',
        path: ['typologies', 0, 'nbAvailable'],
      }),
    ])
  })

  it('rejette aussi une disponibilité absente (champ laissé vide dans le formulaire)', () => {
    expect(schema.safeParse({ typologies: [typology({ nbTotal: 10 })] }).success).toBe(false)
  })

  it('accepte une disponibilité à 0', () => {
    expect(schema.safeParse({ typologies: [typology({ nbTotal: 10, nbAvailable: 0 })] }).success).toBe(true)
  })

  it('accepte une typologie sans total ni disponibilité', () => {
    expect(schema.safeParse({ typologies: [typology({ priceMin: 400 })] }).success).toBe(true)
  })

  it('accepte une modification qui ne contient pas de typologies', () => {
    expect(schema.safeParse({ name: 'Résidence' }).success).toBe(true)
  })

  it('laisse le schéma partagé (import CSV) accepter une typologie avec un total sans disponibilité', () => {
    expect(ZUpdateResidence.safeParse({ typologies: [typology({ nbTotal: 10, nbAvailable: null })] }).success).toBe(true)
  })
})
