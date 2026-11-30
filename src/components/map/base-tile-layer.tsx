import { useTranslations } from 'next-intl'
import { TileLayer } from 'react-leaflet'

const PLAN_IGN_URL =
  'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&TILEMATRIXSET=PM&FORMAT=image/png&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}'

export const BaseTileLayer = () => {
  const tA11y = useTranslations('accessibility')
  // RGAA 6.1 : le lien d'attribution s'ouvre dans une nouvelle fenêtre, annoncée par son aria-label.
  const ignLabel = tA11y('linkNewWindow', { label: 'IGN' })
  return (
    <TileLayer
      url={PLAN_IGN_URL}
      maxZoom={19}
      attribution={`&copy; <a href="https://geoservices.ign.fr/" target="_blank" rel="noopener noreferrer" aria-label="${ignLabel}">IGN</a> – Plan IGN`}
    />
  )
}
