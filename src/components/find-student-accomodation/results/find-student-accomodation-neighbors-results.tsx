'use client'

import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { useLocale, useTranslations } from 'next-intl'
import { parseAsBoolean, parseAsInteger, parseAsString, useQueryStates } from 'nuqs'
import { FC } from 'react'
import { AccomodationCard } from '~/components/find-student-accomodation/card/find-student-accomodation-card'
import cardListStyles from '~/components/ui/card-list.module.css'
import { CardSkeleton } from '~/components/ui/skeleton/card-skeleton'
import { computeExpandedPriceMax, EXPANDED_SEARCH_PAGE_SIZE, EXPANDED_SEARCH_RADIUS_KM } from '~/lib/accommodations-expanded-search'
import { TUser } from '~/lib/types'
import { TTerritory } from '~/schemas/territories'
import { useTRPC } from '~/server/trpc/client'
import { formatCityWithPreposition } from '~/utils/french-contraction'
import styles from './find-student-accomodation-neighbors-results.module.css'

type FindStudentAccomodationNeighborsResultsProps = {
  mainAccommodationIds: number[]
  showFavorite?: boolean
  targetBlank?: boolean
  territory?: TTerritory
  user?: TUser
}

export const FindStudentAccomodationNeighborsResults: FC<FindStudentAccomodationNeighborsResultsProps> = ({
  territory,
  user,
  mainAccommodationIds,
  showFavorite = true,
  targetBlank = false,
}) => {
  const t = useTranslations('findAccomodation.results')
  const locale = useLocale()
  const trpc = useTRPC()
  const [queryStates] = useQueryStates({
    prix: parseAsInteger,
    accessible: parseAsBoolean,
    colocation: parseAsBoolean,
    crous: parseAsBoolean,
    disponible: parseAsBoolean,
    gestionnaire: parseAsString,
  })

  const cityName = 'name' in (territory || {}) ? territory?.name : undefined
  const expandedPriceMax = computeExpandedPriceMax(queryStates.prix)

  const { data: expandedAccommodations, isFetching } = useQuery({
    ...trpc.accommodations.listExpandedByCity.queryOptions({
      city: cityName ?? '',
      radius: EXPANDED_SEARCH_RADIUS_KM,
      page: 1,
      pageSize: EXPANDED_SEARCH_PAGE_SIZE,
      isAccessible: queryStates.accessible || undefined,
      hasColiving: queryStates.colocation || undefined,
      onlyWithAvailability: queryStates.disponible || undefined,
      viewCrous: !!queryStates.crous,
      ownerSlug: queryStates.gestionnaire ?? undefined,
      priceMax: expandedPriceMax,
      excludeIds: mainAccommodationIds,
    }),
    enabled: !!cityName,
  })

  const expandedFeatures = expandedAccommodations?.results || []
  const showLoadingState = !expandedAccommodations

  if (!cityName || (!showLoadingState && !isFetching && expandedFeatures.length === 0)) {
    return null
  }

  return (
    <section className={styles.section}>
      <h2 className="fr-h4 fr-mb-1w">{t('expandedTitle', { city: formatCityWithPreposition(locale, 'de', cityName) })}</h2>
      <p className="fr-text--sm fr-mb-3w">{t('expandedDescription')}</p>

      <ul className={clsx('fr-raw-list', styles.grid)}>
        {expandedFeatures.map((accommodation) => (
          <li key={accommodation.id} className={cardListStyles.item}>
            <AccomodationCard accomodation={accommodation} showFavorite={showFavorite} targetBlank={targetBlank} user={user} />
          </li>
        ))}
        {showLoadingState &&
          Array.from({ length: 6 }).map((_, index) => (
            <li key={index} aria-hidden="true" className={cardListStyles.item}>
              <CardSkeleton />
            </li>
          ))}
      </ul>
    </section>
  )
}
