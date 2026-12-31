export const IMAGE_VARIANT_PREFIX = 'image-variants/'
export const IMAGE_VARIANT_WIDTHS = [256, 640, 828, 1200, 1920] as const
export const IMAGE_VARIANT_QUALITY = 75

const BUCKET_HOSTS = new Set(['monlogementetudiant-s3.s3.gra.io.cloud.ovh.net', 'monlogementetudiant-s3-staging.s3.gra.io.cloud.ovh.net'])
const VARIANT_SOURCE_EXTENSION = /\.(jpe?g|png|webp|avif)$/i

export const hasImageVariants = (key: string): boolean => !key.startsWith(IMAGE_VARIANT_PREFIX) && VARIANT_SOURCE_EXTENSION.test(key)

export const imageVariantKey = (key: string, width: number): string => `${IMAGE_VARIANT_PREFIX}${key}/${width}.webp`

export const imageVariantKeys = (key: string): string[] => IMAGE_VARIANT_WIDTHS.map((width) => imageVariantKey(key, width))

export const pickImageVariantWidth = (requestedWidth: number): number =>
  IMAGE_VARIANT_WIDTHS.find((width) => width >= requestedWidth) ?? IMAGE_VARIANT_WIDTHS[IMAGE_VARIANT_WIDTHS.length - 1]

export function imageVariantUrl(src: string, requestedWidth: number): string | null {
  let url: URL
  try {
    url = new URL(src)
  } catch {
    return null
  }
  if (!BUCKET_HOSTS.has(url.hostname)) return null

  const encodedKey = url.pathname.slice(1)
  if (!hasImageVariants(encodedKey)) return null

  return `${url.origin}/${imageVariantKey(encodedKey, pickImageVariantWidth(requestedWidth))}`
}
