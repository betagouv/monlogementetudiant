import sharp from 'sharp'
import { IMAGE_VARIANT_QUALITY, IMAGE_VARIANT_WIDTHS } from '~/utils/image-variants'

const MAX_INPUT_PIXELS = 268_402_689

export interface ImageVariant {
  width: number
  body: Buffer
  contentType: string
}

export async function generateImageVariants(source: Buffer): Promise<ImageVariant[]> {
  const pipeline = sharp(source, { limitInputPixels: MAX_INPUT_PIXELS }).rotate()
  const variants: ImageVariant[] = []

  for (const width of IMAGE_VARIANT_WIDTHS) {
    const body = await pipeline.clone().resize({ width, withoutEnlargement: true }).webp({ quality: IMAGE_VARIANT_QUALITY }).toBuffer()
    variants.push({ width, body, contentType: 'image/webp' })
  }

  return variants
}

/** Une source illisible par sharp reste servie telle quelle sous les clés de ses variantes. */
export async function buildImageVariants(
  source: Buffer,
  sourceContentType: string,
): Promise<{ variants: ImageVariant[]; fallback: boolean }> {
  try {
    return { variants: await generateImageVariants(source), fallback: false }
  } catch {
    return {
      variants: IMAGE_VARIANT_WIDTHS.map((width) => ({ width, body: source, contentType: sourceContentType })),
      fallback: true,
    }
  }
}
