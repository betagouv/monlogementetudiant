'use client'

import { CSSProperties, FC } from 'react'
import styles from './map-skeleton.module.css'

interface MapSkeletonProps {
  height: number
}

export const MapSkeleton: FC<MapSkeletonProps> = ({ height }) => (
  <div
    className={styles.mapSkeleton}
    style={{ '--map-skeleton-height': `${height}px`, animation: 'pulse 2s cubic-bezier(0.4, 0, 0.6, 1) infinite' } as CSSProperties}
  />
)
