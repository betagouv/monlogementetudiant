import { describe, expect, it } from 'vitest'
import { hasImageVariants, imageVariantKeys, imageVariantUrl, pickImageVariantWidth } from './image-variants'

const BUCKET = 'https://monlogementetudiant-s3.s3.gra.io.cloud.ovh.net'

describe('hasImageVariants', () => {
  it('retient les formats matriciels, quelle que soit la casse', () => {
    expect(hasImageVariants('accommodations/a.jpg')).toBe(true)
    expect(hasImageVariants('seqens-images/Photo 1.JPEG')).toBe(true)
    expect(hasImageVariants('accommodations/a.webp')).toBe(true)
  })

  it('écarte les autres formats et les variantes elles-mêmes', () => {
    expect(hasImageVariants('accommodations/a.gif')).toBe(false)
    expect(hasImageVariants('accommodations/a.svg')).toBe(false)
    expect(hasImageVariants('accommodations/sans-extension')).toBe(false)
    expect(hasImageVariants('image-variants/accommodations/a.jpg/640.webp')).toBe(false)
  })
})

describe('pickImageVariantWidth', () => {
  it('prend la plus petite variante suffisante', () => {
    expect(pickImageVariantWidth(96)).toBe(256)
    expect(pickImageVariantWidth(640)).toBe(640)
    expect(pickImageVariantWidth(750)).toBe(828)
  })

  it('plafonne à la plus grande variante', () => {
    expect(pickImageVariantWidth(3840)).toBe(1920)
  })
})

describe('imageVariantKeys', () => {
  it('range les variantes sous la clé de leur source', () => {
    expect(imageVariantKeys('accommodations/a.jpg')).toEqual([
      'image-variants/accommodations/a.jpg/256.webp',
      'image-variants/accommodations/a.jpg/640.webp',
      'image-variants/accommodations/a.jpg/828.webp',
      'image-variants/accommodations/a.jpg/1200.webp',
      'image-variants/accommodations/a.jpg/1920.webp',
    ])
  })
})

describe('imageVariantUrl', () => {
  it("pointe vers la variante dans le bucket d'origine", () => {
    expect(imageVariantUrl(`${BUCKET}/accommodations/a.jpg`, 390)).toBe(`${BUCKET}/image-variants/accommodations/a.jpg/640.webp`)
  })

  it('encode les clés historiques avec espaces et accents', () => {
    expect(imageVariantUrl(`${BUCKET}/seqens-images/Résidence A/photo 1.jpg`, 256)).toBe(
      `${BUCKET}/image-variants/seqens-images/R%C3%A9sidence%20A/photo%201.jpg/256.webp`,
    )
  })

  it('ignore les hôtes tiers, les chemins locaux et les formats sans variante', () => {
    expect(imageVariantUrl('https://example.com/accommodations/a.jpg', 640)).toBeNull()
    expect(imageVariantUrl('/images/cover.jpg', 640)).toBeNull()
    expect(imageVariantUrl(`${BUCKET}/accommodations/a.gif`, 640)).toBeNull()
  })
})
