import Button from '@codegouvfr/react-dsfr/Button'
import Link from 'next/link'
import { getLocale, getTranslations } from 'next-intl/server'
import AccommodationMap from '~/app/(public)/trouver-un-logement-etudiant/ville/[location]/[slug]/accommodation-map'
import { getWordpressCityGuideUrl } from '~/server/services/wordpress-city-guides'
import { formatCityWithPreposition } from '~/utils/french-contraction'
import styles from './logement.module.css'

type AddressItem = {
  address: string
  city: string
  postalCode: string
  isMain: boolean
}

type AccommodationLocalisationProps = {
  addresses: AddressItem[]
  positions: [number, number][]
  city: string
  citySlug?: string | null
}

export const AccommodationLocalisation = async ({ addresses, positions, city, citySlug }: AccommodationLocalisationProps) => {
  const [t, locale, cityGuideUrl] = await Promise.all([getTranslations('accomodation'), getLocale(), getWordpressCityGuideUrl(citySlug)])

  const sorted = [...addresses].sort((a, b) => Number(b.isMain) - Number(a.isMain))

  return (
    <div className={styles.locationContent}>
      <div className={styles.locationInfo}>
        <h3 className="fr-h4">{t('location.title')}</h3>
        {sorted.map((a, i) => (
          <div key={`${a.address}-${a.postalCode}-${i}`} className="fr-flex fr-direction-column">
            {a.address && <p className="fr-mb-0">{a.address}</p>}
            <Link
              className="fr-link fr-link--no-underline fr-text--underline"
              href={`/trouver-un-logement-etudiant/ville/${encodeURIComponent(a.city)}`}
            >
              {a.postalCode} {a.city}
            </Link>
          </div>
        ))}
        {cityGuideUrl && (
          <>
            <hr className="fr-mt-3w fr-pb-3w" />
            <p className="fr-text--lg fr-text--bold fr-mb-2w">
              {t('location.cityGuideTitle', { cityFormatted: formatCityWithPreposition(locale, 'à', city) })}
            </p>
            <div>
              <Button priority="tertiary" size="small" linkProps={{ href: cityGuideUrl, target: '_self' }}>
                {t('location.cityGuideCta', { city })}
              </Button>
            </div>
          </>
        )}
      </div>
      <div style={{ width: '50%' }} className="fr-hidden fr-unhidden-sm">
        <AccommodationMap positions={positions} />
      </div>
    </div>
  )
}
