'use client'

import { FC, useEffect } from 'react'
import { MapContainer, useMap } from 'react-leaflet'
import { BaseTileLayer } from '~/components/map/base-tile-layer'
import 'leaflet/dist/leaflet.css'
import 'leaflet-defaulticon-compatibility/dist/leaflet-defaulticon-compatibility.css'
import 'leaflet-defaulticon-compatibility'
import styles from './city-map.module.css'

const BoundsHandler: FC<{ bbox: string }> = ({ bbox }) => {
  const map = useMap()

  useEffect(() => {
    if (bbox) {
      const [west, south, east, north] = bbox.split(',').map(Number)
      map.fitBounds([
        [south, west],
        [north, east],
      ])
    }
  }, [bbox, map])

  return null
}

export const CityMap: FC<{ bbox: string }> = ({ bbox }) => {
  return (
    <MapContainer zoom={16} className={styles.mapContainer}>
      <BaseTileLayer />
      <BoundsHandler bbox={bbox} />
    </MapContainer>
  )
}
