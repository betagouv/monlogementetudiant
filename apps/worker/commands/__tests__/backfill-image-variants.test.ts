import { describe, expect, it, vi } from 'vitest'
import { imageVariantKeys } from '~/utils/image-variants'

vi.mock('~/server/services/s3', () => ({
  s3: { send: vi.fn() },
  uploadImageVariants: vi.fn(),
  IMAGE_CACHE_PREFIX: 'image-cache/',
  PURGE_ARCHIVE_PREFIX: 'purges/',
}))

const { __testing } = await import('../backfill-image-variants')

describe('selectPendingKeys', () => {
  it('ne retient que les images sans jeu complet de variantes', () => {
    const complete = imageVariantKeys('accommodations/complete.jpg')
    const partial = imageVariantKeys('accommodations/partielle.jpg').slice(0, 2)

    const pending = __testing.selectPendingKeys(
      [
        'accommodations/complete.jpg',
        'accommodations/partielle.jpg',
        'accommodations/nouvelle.png',
        'accommodations/animation.gif',
        'image-cache/abc.webp',
        'purges/2026.ndjson',
        ...complete,
      ],
      new Set([...complete, ...partial]),
    )

    expect(pending).toEqual(['accommodations/partielle.jpg', 'accommodations/nouvelle.png'])
  })
})
