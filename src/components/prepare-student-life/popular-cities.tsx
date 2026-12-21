'use client'

import Alert from '@codegouvfr/react-dsfr/Alert'
import Tile from '@codegouvfr/react-dsfr/Tile'
import clsx from 'clsx'
import { useTranslations } from 'next-intl'
import { useQueryState } from 'nuqs'
import { FC } from 'react'
import { useCities } from '~/hooks/use-cities'
import { TCity } from '~/schemas/territories'
import { wpCityUrl } from '~/utils/wp-redirect'
import styles from './popular-cities.module.css'

interface PopularCitiesProps {
  cities: TCity[]
}

export const PopularCities: FC<PopularCitiesProps> = ({ cities }) => {
  const t = useTranslations('prepareStudentLife')
  const tA11y = useTranslations('accessibility')
  const [departmentQuery] = useQueryState('department')

  const { data, isLoading } = useCities()

  if (isLoading) return null

  if (data?.length === 0) return <Alert severity="info" title={t('noResultTitle')} description={t('noResultDescription')} />
  const sortedCities = data?.sort((a: TCity, b: TCity) => a.name.localeCompare(b.name))

  return (
    <>
      {!departmentQuery && (
        <div className={clsx('fr-flex fr-justify-content-center fr-mb-2w', styles.popularCitiesTitle)}>
          <h3>{t('popularCities')}</h3>
        </div>
      )}
      <div className={styles.tilesGrid}>
        {(sortedCities || cities).map((city) => {
          const desc = !!city.nbTotalApartments && t('cityAccommodationsCount', { count: city.nbTotalApartments })
          return (
            <Tile
              noIcon
              key={city.id}
              desc={desc}
              detail={city.priceMin ? t('minimumBudget', { price: city.priceMin }) : undefined}
              linkProps={{
                href: wpCityUrl(city.slug),
                target: '_blank',
                rel: 'noopener noreferrer',
                'aria-label': tA11y('linkNewWindow', { label: city.name }),
              }}
              orientation="vertical"
              title={city.name}
              titleAs="h3"
              classes={{ root: styles.tileContainer, title: styles.tileTitle }}
            />
          )
        })}
      </div>
    </>
  )
}
