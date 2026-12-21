'use client'

import Button from '@codegouvfr/react-dsfr/Button'
import Input from '@codegouvfr/react-dsfr/Input'
import { createModal } from '@codegouvfr/react-dsfr/Modal'
import clsx from 'clsx'
import { useTranslations } from 'next-intl'
import { parseAsBoolean, parseAsInteger, parseAsString, useQueryStates } from 'nuqs'
import { FC, useId, useState } from 'react'
import { FindStudentAccessibleAccomodationSwitch } from '~/components/find-student-accomodation/header/find-student-accessible-accomodation-switch'
import { FindStudentAccommodationActiveFilters } from '~/components/find-student-accomodation/header/find-student-accommodation-active-filters'
import { FindStudentAccommodationAvailabilitySwitch } from '~/components/find-student-accomodation/header/find-student-accommodation-availability-switch'
import { FindStudentAccommodationCrousFilter } from '~/components/find-student-accomodation/header/find-student-accommodation-crous-filter'
import { FindStudentAccommodationPrice } from '~/components/find-student-accomodation/header/find-student-accommodation-price'
import { FindStudentColivingAccomodationSwitch } from '~/components/find-student-accomodation/header/find-student-coliving-accomodation'
import { WidgetFilterKey } from '~/components/widget/widget-filters'
import { useSearchCities } from '~/hooks/use-search-cities'
import { TCity } from '~/schemas/territories'
import styles from './widget-accommodation-filters.module.css'

const widgetMobileFiltersModal = createModal({
  id: 'widget-mobile-filters-modal',
  isOpenedByDefault: false,
})

type WidgetAccommodationFiltersProps = {
  initialCity?: string
  showLocationInput: boolean
  visibleFilters: WidgetFilterKey[]
}

export const WidgetAccommodationFilters: FC<WidgetAccommodationFiltersProps> = ({ initialCity, showLocationInput, visibleFilters }) => {
  const t = useTranslations('findAccomodation')
  const tHeader = useTranslations('findAccomodation.header')
  const [, setLocationQueryStates] = useQueryStates({
    city: parseAsString,
    page: parseAsInteger,
  })
  const { data: cities, isError, searchQuery, setSearchQuery, searchQueryState, setSearchQueryState } = useSearchCities()
  const [showResults, setShowResults] = useState(false)

  const [{ accessible, colocation }] = useQueryStates({
    accessible: parseAsBoolean,
    colocation: parseAsBoolean,
  })

  const hasAdvancedFilters = visibleFilters.includes('accessible') || visibleFilters.includes('colocation')
  const [showAdvanced, setShowAdvanced] = useState(() => !!accessible || !!colocation)
  const advancedFiltersId = useId()

  const handleInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    setSearchQuery(event.target.value)
    setShowResults(true)
  }

  const handleCitySelect = (city: TCity) => {
    setLocationQueryStates({ city: city.slug, page: 1 })
    setSearchQuery(city.name)
    setSearchQueryState(city.slug)
    setShowResults(false)
  }

  const showVilleInput = showLocationInput && visibleFilters.includes('ville')

  const locationInputContent = showVilleInput ? (
    <div className="fr-position-relative">
      <Input
        classes={{ root: 'fr-mb-0' }}
        label={t('header.inputLabel')}
        iconId="ri-map-pin-2-line"
        nativeInputProps={{
          onChange: handleInputChange,
          onFocus: () => {
            setShowResults(true)
            setSearchQuery('')
            setSearchQueryState('')
          },
          value: searchQuery || initialCity || '',
          placeholder: t('header.inputLabel'),
        }}
        state={isError ? 'error' : 'default'}
      />
      {showResults && cities && cities.length > 0 && !searchQueryState && (
        <div className={styles.dropdown}>
          <ul className={styles.list}>
            {cities.map((city) => (
              <li key={city.id} className={styles.dropdownItem} onClick={() => handleCitySelect(city)}>
                {city.name} {city.departmentCode ? `(${city.departmentCode})` : ''}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  ) : null

  return (
    <>
      {/* Desktop */}
      <div className={styles.container}>
        <div className={styles.mainRow}>
          {locationInputContent}
          {visibleFilters.includes('disponibilites') && <FindStudentAccommodationAvailabilitySwitch widget />}
          {visibleFilters.includes('prix') && <FindStudentAccommodationPrice pageSize={6} widget />}
          {visibleFilters.includes('crous') && <FindStudentAccommodationCrousFilter />}
          {hasAdvancedFilters && (
            <Button
              className={styles.toggleButton}
              priority="tertiary"
              onClick={() => setShowAdvanced((v) => !v)}
              nativeButtonProps={{ 'aria-expanded': showAdvanced, 'aria-controls': advancedFiltersId }}
            >
              {showAdvanced ? tHeader('advancedFiltersHide') : tHeader('advancedFiltersShow')}
            </Button>
          )}
        </div>

        {hasAdvancedFilters && (
          <div id={advancedFiltersId} className={styles.advancedRow} hidden={!showAdvanced}>
            {showAdvanced && (
              <>
                {visibleFilters.includes('accessible') && <FindStudentAccessibleAccomodationSwitch widget />}
                {visibleFilters.includes('colocation') && <FindStudentColivingAccomodationSwitch widget />}
              </>
            )}
          </div>
        )}
      </div>

      {/* Mobile */}
      <div className={styles.mobileContainer}>
        <div className={clsx(styles.mobileRow, !showVilleInput && styles.mobileRowNoInput)}>
          {locationInputContent}
          <Button iconId="ri-equalizer-line" priority="secondary" title={tHeader('filtersCta')} {...widgetMobileFiltersModal.buttonProps} />
        </div>
        <FindStudentAccommodationActiveFilters />
        <widgetMobileFiltersModal.Component
          title={tHeader('filtersCta')}
          buttons={[{ children: tHeader('applyFilters'), onClick: () => widgetMobileFiltersModal.close() }]}
        >
          <div className="fr-flex fr-direction-column fr-flex-gap-8v">
            {visibleFilters.includes('crous') && <FindStudentAccommodationCrousFilter />}
            {visibleFilters.includes('disponibilites') && <FindStudentAccommodationAvailabilitySwitch />}
            {visibleFilters.includes('prix') && <FindStudentAccommodationPrice />}
            {visibleFilters.includes('accessible') && <FindStudentAccessibleAccomodationSwitch />}
            {visibleFilters.includes('colocation') && <FindStudentColivingAccomodationSwitch />}
          </div>
        </widgetMobileFiltersModal.Component>
      </div>
    </>
  )
}
