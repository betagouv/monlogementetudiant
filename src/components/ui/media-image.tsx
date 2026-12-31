'use client'

import Image, { type ImageProps } from 'next/image'
import { mediaImageLoader } from '~/utils/media-image-loader'

export const MediaImage = ({ alt, ...props }: Omit<ImageProps, 'loader' | 'src'> & { src: string }) => (
  <Image {...props} alt={alt} loader={mediaImageLoader} />
)
