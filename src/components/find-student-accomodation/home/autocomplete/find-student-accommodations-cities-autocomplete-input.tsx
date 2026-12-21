'use client'

import Input from '@codegouvfr/react-dsfr/Input'
import clsx from 'clsx'
import { useTranslations } from 'next-intl'
import { useQueryState } from 'nuqs'
import { FC } from 'react'
import { FindStudentAccommodationCitiesAutocompleteResults } from '~/components/find-student-accomodation/home/autocomplete/find-student-accommodations-cities-autocomplete-results'
import { LiveRegion } from '~/components/ui/live-region'
import { useCombobox } from '~/hooks/use-combobox'
import { useSearchCities } from '~/hooks/use-search-cities'
import { trackEvent } from '~/lib/tracking'
import { TCity } from '~/schemas/territories'
import { useTRPCClient } from '~/server/trpc/client'
import styles from './find-student-accommodations-cities-autocomplete-input.module.css'

export const FindStudentAccommodationCitiesAutocompleteInput: FC = () => {
  const t = useTranslations('prepareStudentLife')
  const [_, setBboxQuery] = useQueryState('bbox')
  const { data, isError, searchQuery, searchQueryState, setSearchQuery, setSearchQueryState } = useSearchCities()
  const trpcClient = useTRPCClient()

  const handleInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    setSearchQuery(event.target.value)
  }

  const handleOnFocus = () => {
    setSearchQuery('')
    setSearchQueryState('')
  }

  const handleOnClickItem = (item: TCity) => {
    trackEvent({ category: 'Recherche', action: 'recherche ville', name: item.name })
    trpcClient.tracking.logSearch.mutate({ type: 'city', id: item.id }).catch(() => undefined)
    const formattedBbox = `${item.bbox.xmin},${item.bbox.ymin},${item.bbox.xmax},${item.bbox.ymax}`
    setBboxQuery(formattedBbox)
    setSearchQuery(item.name)
    setSearchQueryState(item.slug)
  }

  const suggestions = data ?? []
  const isOpen = suggestions.length > 0 && !!searchQuery && !searchQueryState
  const { inputProps, listboxProps, getOptionProps, activeIndex, announcement } = useCombobox<TCity>({
    id: 'recherche-ville',
    items: suggestions,
    isOpen,
    onSelect: handleOnClickItem,
    onClose: () => setSearchQueryState(searchQuery),
  })

  return (
    <div className={clsx('fr-position-relative', styles.container)}>
      <Input
        classes={{ root: 'fr-mb-0' }}
        label={t('city')}
        iconId="ri-search-line"
        nativeInputProps={{
          onFocus: handleOnFocus,
          onChange: handleInputChange,
          value: searchQuery,
          autoComplete: 'address-level2',
          ...inputProps,
        }}
        state={isError ? 'error' : 'default'}
      />

      <LiveRegion message={announcement} />

      {isOpen && (
        <FindStudentAccommodationCitiesAutocompleteResults
          data={suggestions}
          listboxProps={listboxProps}
          getOptionProps={getOptionProps}
          activeIndex={activeIndex}
        />
      )}
    </div>
  )
}
