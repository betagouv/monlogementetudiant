import { IMAGE_VARIANT_QUALITY, imageVariantUrl } from '~/utils/image-variants'

const optimizerUrl = (src: string, width: number, quality?: number): string =>
  `/_next/image?url=${encodeURIComponent(src)}&w=${width}&q=${quality ?? IMAGE_VARIANT_QUALITY}`

const imageVariantsEnabled = (): boolean => process.env.NEXT_PUBLIC_IMAGE_VARIANTS_ENABLED === '1'

export function mediaImageLoader({ src, width, quality }: { src: string; width: number; quality?: number }): string {
  const variant = imageVariantsEnabled() ? imageVariantUrl(src, width) : null
  return variant ?? optimizerUrl(src, width, quality)
}
