'use client'

import { SegmentedControl } from '@codegouvfr/react-dsfr/SegmentedControl'
import clsx from 'clsx'
import { useLocale, useTranslations } from 'next-intl'
import { parseAsBoolean, parseAsString, useQueryStates } from 'nuqs'
import { FC } from 'react'
import { useAccomodations } from '~/hooks/use-accomodations'
import { trackEvent } from '~/lib/tracking'
import { TTerritory } from '~/schemas/territories'
import { formatCityWithPreposition } from '~/utils/french-contraction'
import { sPluriel } from '~/utils/sPluriel'
import styles from './find-student-accomodation-sort-view.module.css'

type FindStudentAccomodationSortViewProps = {
  territory?: TTerritory
}
export const FindStudentAccomodationSortView: FC<FindStudentAccomodationSortViewProps> = ({ territory }) => {
  const [queryStates, setQueryStates] = useQueryStates({
    bbox: parseAsString,
    crous: parseAsBoolean,
    ['recherche-par-carte']: parseAsBoolean.withDefault(false),
    vue: parseAsString.withDefault('grille'),
  })
  const t = useTranslations('findAccomodation.filters')
  const locale = useLocale()
  const { data: accommodations } = useAccomodations()

  const hasResults = !!accommodations && accommodations.count > 0

  // React ne met à jour que la propriété `checked` des boutons radio contrôlés : l'attribut
  // HTML restait figé sur la vue initiale et les technologies d'assistance restituaient un état
  // erroné (RGAA 7.1). La ref (recréée à chaque rendu) resynchronise l'attribut.
  const syncCheckedAttribute = (checked: boolean) => (input: HTMLInputElement | null) => {
    if (input) input.defaultChecked = checked
  }

  const pluralize = sPluriel(accommodations?.count ?? 0)
  const title =
    territory?.name && !queryStates['recherche-par-carte']
      ? t(queryStates.crous ? 'crousAccommodationsWithLocation' : 'nonCrousAccommodationsWithLocation', {
          pluralize,
          locationFormatted: formatCityWithPreposition(locale, 'à', territory.name),
        })
      : queryStates.crous
        ? t('crousAccommodations', { pluralize })
        : t('nonCrousAccommodations', { pluralize })
  return (
    <div className={clsx('fr-flex', hasResults ? 'fr-justify-content-space-between' : 'fr-justify-content-end', styles.headerContainer)}>
      <div role="status" aria-live="polite">
        {accommodations && accommodations.count > 0 && (
          <h2 className="h4">
            {accommodations.count} {title}
          </h2>
        )}
      </div>
      <div className="fr-flex fr-flex-gap-4v">
        <div className={clsx('fr-hidden fr-unhidden-md', styles.viewSwitch)}>
          <SegmentedControl
            hideLegend
            legend={t('view')}
            segments={[
              {
                label: t('grid'),
                iconId: 'ri-layout-grid-2-line',
                nativeInputProps: {
                  checked: queryStates.vue === 'grille',
                  ref: syncCheckedAttribute(queryStates.vue === 'grille'),
                  onChange: () => {
                    trackEvent({ category: 'Recherche', action: 'changement vue', name: 'grille' })
                    setQueryStates({ vue: 'grille' })
                  },
                },
              },
              {
                label: t('map'),
                iconId: 'ri-road-map-fill',
                nativeInputProps: {
                  checked: queryStates.vue === 'carte',
                  ref: syncCheckedAttribute(queryStates.vue === 'carte'),
                  onChange: () => {
                    trackEvent({ category: 'Recherche', action: 'changement vue', name: 'carte' })
                    setQueryStates({ vue: 'carte' })
                  },
                },
              },
            ]}
          />
        </div>
      </div>
    </div>
  )
}
