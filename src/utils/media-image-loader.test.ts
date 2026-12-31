import { afterEach, describe, expect, it, vi } from 'vitest'
import { mediaImageLoader } from './media-image-loader'

const BUCKET = 'https://monlogementetudiant-s3.s3.gra.io.cloud.ovh.net'

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('mediaImageLoader', () => {
  const src = `${BUCKET}/accommodations/a.jpg`

  it("garde l'optimiseur Next tant que les variantes ne sont pas activées", () => {
    vi.stubEnv('NEXT_PUBLIC_IMAGE_VARIANTS_ENABLED', '0')
    expect(mediaImageLoader({ src, width: 640 })).toBe(`/_next/image?url=${encodeURIComponent(src)}&w=640&q=75`)
  })

  it('sert la variante une fois activées', () => {
    vi.stubEnv('NEXT_PUBLIC_IMAGE_VARIANTS_ENABLED', '1')
    expect(mediaImageLoader({ src, width: 640 })).toBe(`${BUCKET}/image-variants/accommodations/a.jpg/640.webp`)
  })

  it("retombe sur l'optimiseur pour une image sans variante", () => {
    vi.stubEnv('NEXT_PUBLIC_IMAGE_VARIANTS_ENABLED', '1')
    const gif = `${BUCKET}/accommodations/a.gif`
    expect(mediaImageLoader({ src: gif, width: 640 })).toBe(`/_next/image?url=${encodeURIComponent(gif)}&w=640&q=75`)
  })
})
