'use client'

import Image, { type ImageLoaderProps, type ImageProps } from 'next/image'
import { imageVariantUrl } from '~/utils/image-variants'

const variantLoader = ({ src, width }: ImageLoaderProps) => imageVariantUrl(src, width) ?? src

export const MediaImage = ({ alt, src, ...props }: Omit<ImageProps, 'loader' | 'src' | 'unoptimized'> & { src: string }) =>
  imageVariantUrl(src, 0) ? (
    <Image {...props} src={src} alt={alt} loader={variantLoader} />
  ) : (
    <Image {...props} src={src} alt={alt} unoptimized />
  )
