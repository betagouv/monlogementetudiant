'use client'

import clsx from 'clsx'
import dynamic from 'next/dynamic'
import { usePathname } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { parseAsBoolean, parseAsInteger, parseAsString, useQueryStates } from 'nuqs'
import { FC, Fragment, Suspense, useEffect, useMemo } from 'react'
import { FindStudentAccommodationAlertBanner } from '~/components/find-student-accomodation/alert-banner/find-student-accommodation-alert-banner'
import { AccomodationCard } from '~/components/find-student-accomodation/card/find-student-accomodation-card'
import { MapSkeleton } from '~/components/map/map-skeleton'
import cardListStyles from '~/components/ui/card-list.module.css'
import { Pagination } from '~/components/ui/pagination'
import { CardSkeleton } from '~/components/ui/skeleton/card-skeleton'
import { useAccomodations } from '~/hooks/use-accomodations'
import { trackEvent } from '~/lib/tracking'
import { TUser } from '~/lib/types'
import { TGetAccomodationsResponse } from '~/schemas/accommodations/get-accommodations'
import { TTerritory } from '~/schemas/territories'
import styles from './find-student-accomodation-results.module.css'

type FindStudentAccomodationResultsProps = {
  territory?: TTerritory
  categoryKey?: string
  isAcademy?: boolean
  user?: TUser
}

type FindStudentAccomodationResultsContentProps = FindStudentAccomodationResultsProps & {
  accommodations?: TGetAccomodationsResponse
  isFetching: boolean
}

export const FindStudentAccomodationResults: FC<FindStudentAccomodationResultsProps> = ({ territory, isAcademy, user }) => {
  const { data, isFetching } = useAccomodations()

  return (
    <FindStudentAccomodationResultsContent
      territory={territory}
      isAcademy={isAcademy}
      user={user}
      accommodations={data}
      isFetching={isFetching}
    />
  )
}

const ALERT_BANNER_POSITION = { grille: 3, carte: 2 } as const

export const FindStudentAccomodationResultsContent: FC<FindStudentAccomodationResultsContentProps> = ({
  territory,
  categoryKey,
  user,
  accommodations,
  isFetching,
}) => {
  const t = useTranslations('findAccomodation.results')
  const pathname = usePathname()
  const [queryStates] = useQueryStates({
    academie: parseAsString,
    alerte: parseAsBoolean,
    vue: parseAsString,
    page: parseAsInteger,
    bbox: parseAsString,
    prix: parseAsInteger,
    accessible: parseAsBoolean,
    colocation: parseAsBoolean,
    crous: parseAsBoolean,
    disponible: parseAsBoolean,
    ['recherche-par-carte']: parseAsBoolean,
  })

  const isMapSearch = !!queryStates['recherche-par-carte']
  useEffect(() => {
    if (!isMapSearch && accommodations?.results && accommodations.results.length < 6) {
      window.scrollTo({ behavior: 'smooth', top: 0 })
    }
  }, [accommodations?.results.length])

  const hasNoResults = accommodations?.count === 0
  const isMapView = queryStates.vue === 'carte'
  const accommodationGridClassName = clsx(styles.accommodationGrid, isMapView && styles.accommodationGridMap)
  const accomodationsContainerClassName = clsx(styles.accomodationsContainer, isMapView && styles.accomodationsContainerMap)
  const results = accommodations?.results || []
  const alertBannerIndex = Math.min(isMapView ? ALERT_BANNER_POSITION.carte : ALERT_BANNER_POSITION.grille, results.length) - 1
  const alertBanner =
    territory && !queryStates.alerte ? (
      <FindStudentAccommodationAlertBanner territory={territory} categoryKey={categoryKey} isAuthenticated={!!user} compact={isMapView} />
    ) : null

  const AccomodationsMap = useMemo(
    () =>
      dynamic(() => import('~/components/map/accomodations-map').then((mod) => mod.AccomodationsMap), {
        loading: () => <MapSkeleton height={700} />,
        ssr: false,
      }),
    [],
  )

  const card = (
    <Suspense fallback={<MapSkeleton height={700} />}>
      <AccomodationsMap />
    </Suspense>
  )

  return (
    <>
      <div className="fr-hidden-sm">{card}</div>
      <div className="fr-flex fr-justify-content-space-between fr-flex-gap-4v">
        <div className={accomodationsContainerClassName}>
          <ul className={clsx('fr-raw-list', accommodationGridClassName)} aria-busy={isFetching}>
            {results.map((accommodation, index) => (
              <Fragment key={accommodation.id}>
                <li className={cardListStyles.item}>
                  <AccomodationCard accomodation={accommodation} user={user} />
                </li>
                {index === alertBannerIndex && alertBanner && <li className={styles.fullRow}>{alertBanner}</li>}
              </Fragment>
            ))}
          </ul>
          {!accommodations && isFetching && (
            <div aria-hidden="true" className={accommodationGridClassName}>
              {Array.from({ length: 24 }).map((_, index) => (
                <CardSkeleton key={index} />
              ))}
            </div>
          )}

          {hasNoResults && (
            <div className="fr-col-md-11">
              <h2 className="fr-h3">{t('noResult')}</h2>
              <p className="fr-mb-0">{t('description')}</p>
              <p>{t('description2')}</p>
            </div>
          )}
          {hasNoResults && alertBanner}
        </div>

        {queryStates.vue === 'carte' && (
          <div className={clsx('fr-hidden', 'fr-unhidden-sm', styles.mapContainer, hasNoResults && styles.mapContainerNoResults)}>
            {card}
          </div>
        )}
      </div>
      <div className={accomodationsContainerClassName}>
        {accommodations && accommodations.count > accommodations.pageSize && (
          <div className="fr-flex fr-justify-content-center fr-py-4w">
            <Pagination
              showFirstLast={false}
              count={Math.ceil(accommodations.count / accommodations.pageSize)}
              defaultPage={queryStates.page ?? 1}
              getPageLinkProps={(page: number) => {
                const params = new URLSearchParams()
                if (queryStates.vue) params.set('vue', queryStates.vue)

                const hasMapInteraction = !!queryStates['recherche-par-carte']
                if (hasMapInteraction && queryStates.bbox) {
                  params.set('bbox', queryStates.bbox)
                  params.set('recherche-par-carte', 'true')
                } else if (queryStates.academie) {
                  params.set('academie', queryStates.academie)
                } else if (queryStates.bbox) {
                  params.set('bbox', queryStates.bbox)
                }

                if (queryStates.accessible) {
                  params.set('accessible', 'true')
                }
                if (queryStates.colocation) {
                  params.set('colocation', 'true')
                }
                if (queryStates.prix) {
                  params.set('prix', queryStates.prix.toString())
                }
                if (queryStates.crous) {
                  params.set('crous', 'true')
                }
                if (queryStates.disponible) {
                  params.set('disponible', 'true')
                }
                if (queryStates.alerte) {
                  params.set('alerte', 'true')
                }
                params.set('page', page.toString())
                return {
                  href: `${pathname}?${params.toString()}`,
                  onClick: () => trackEvent({ category: 'Recherche', action: 'pagination', value: page }),
                }
              }}
            />
          </div>
        )}
      </div>
    </>
  )
}
