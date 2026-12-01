import { describe, expect, it } from 'vitest'
import { createAccommodation, createExternalSource, createOwner } from '~/__tests__/fixtures/factories'

const { findExistingAccommodation } = await import('../import-crous')

const NAME = 'Résidence Universitaire Les Tilleuls'

describe('findExistingAccommodation (import CROUS)', () => {
  it('ne fusionne pas une nouvelle résidence avec une homonyme liée à un code encore présent dans le fichier', async () => {
    const owner = await createOwner({ name: 'CROUS Match 1', slug: 'crous-match-1' })
    const homonym = await createAccommodation({ name: NAME, slug: 'tilleuls-lyon', ownerId: owner.id })
    await createExternalSource({ accommodationId: homonym.id, source: 'crous', sourceId: 'UAI-LYON' })

    const match = await findExistingAccommodation({
      sourceId: 'UAI-NANCY',
      name: NAME,
      ownerId: owner.id,
      claimedSourceIds: new Set(['UAI-LYON', 'UAI-NANCY']),
    })

    expect(match).toBeNull()
  })

  it('retrouve par son nom une résidence dont le code CROUS a changé', async () => {
    const owner = await createOwner({ name: 'CROUS Match 2', slug: 'crous-match-2' })
    const residence = await createAccommodation({ name: NAME, slug: 'tilleuls-code-change', ownerId: owner.id })
    await createExternalSource({ accommodationId: residence.id, source: 'crous', sourceId: 'UAI-ANCIEN' })

    const match = await findExistingAccommodation({
      sourceId: 'UAI-NOUVEAU',
      name: NAME,
      ownerId: owner.id,
      claimedSourceIds: new Set(['UAI-NOUVEAU']),
    })

    expect(match?.id).toBe(residence.id)
  })

  it('retrouve par son nom une résidence historique jamais liée', async () => {
    const owner = await createOwner({ name: 'CROUS Match 3', slug: 'crous-match-3' })
    const residence = await createAccommodation({ name: NAME, slug: 'tilleuls-historique', ownerId: owner.id })

    const match = await findExistingAccommodation({
      sourceId: 'UAI-X',
      name: NAME,
      ownerId: owner.id,
      claimedSourceIds: new Set(['UAI-X']),
    })

    expect(match?.id).toBe(residence.id)
  })

  it('crée plutôt que de fusionner au hasard quand plusieurs candidates portent le même nom', async () => {
    const owner = await createOwner({ name: 'CROUS Match 4', slug: 'crous-match-4' })
    await createAccommodation({ name: NAME, slug: 'tilleuls-a', ownerId: owner.id })
    await createAccommodation({ name: NAME, slug: 'tilleuls-b', ownerId: owner.id })

    const match = await findExistingAccommodation({
      sourceId: 'UAI-Y',
      name: NAME,
      ownerId: owner.id,
      claimedSourceIds: new Set(['UAI-Y']),
    })

    expect(match).toBeNull()
  })
})
