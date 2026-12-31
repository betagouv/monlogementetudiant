import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { IMAGE_VARIANT_WIDTHS } from '~/utils/image-variants'
import { buildImageVariants, generateImageVariants } from './image-variants'

const jpeg = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: { r: 200, g: 80, b: 40 } } })
    .jpeg()
    .toBuffer()

describe('generateImageVariants', () => {
  it('produit une variante WebP par largeur', async () => {
    const variants = await generateImageVariants(await jpeg(2400, 1600))

    expect(variants.map((variant) => variant.width)).toEqual([...IMAGE_VARIANT_WIDTHS])
    for (const variant of variants) {
      const metadata = await sharp(variant.body).metadata()
      expect(metadata.format).toBe('webp')
      expect(metadata.width).toBe(variant.width)
      expect(variant.contentType).toBe('image/webp')
    }
  })

  it("n'agrandit pas une source plus petite que la variante", async () => {
    const variants = await generateImageVariants(await jpeg(500, 300))

    const widths = await Promise.all(variants.map(async (variant) => (await sharp(variant.body).metadata()).width))
    expect(widths).toEqual([256, 500, 500, 500, 500])
  })
})

describe('buildImageVariants', () => {
  it('recopie la source telle quelle quand elle est illisible', async () => {
    const source = Buffer.from('pas une image')
    const { variants, fallback } = await buildImageVariants(source, 'image/jpeg')

    expect(fallback).toBe(true)
    expect(variants).toHaveLength(IMAGE_VARIANT_WIDTHS.length)
    expect(variants.every((variant) => variant.body === source && variant.contentType === 'image/jpeg')).toBe(true)
  })

  it('signale une génération normale', async () => {
    const { fallback } = await buildImageVariants(await jpeg(800, 600), 'image/jpeg')
    expect(fallback).toBe(false)
  })
})
