'use client'

import Input from '@codegouvfr/react-dsfr/Input'
import clsx from 'clsx'
import { useTranslations } from 'next-intl'
import { FC, useEffect, useState } from 'react'
import { useFormContext } from 'react-hook-form'
import { LiveRegion } from '~/components/ui/live-region'
import { useCombobox } from '~/hooks/use-combobox'
import { useTerritories } from '~/hooks/use-territories'
import { TCreateAlertRequest } from '~/schemas/alerts/create-alert'
import { TAcademyOrDepartment, TCity } from '~/schemas/territories'
import styles from './student-alert-location.module.css'

interface StudentAlertLocationProps {
  error?: string
  initialLocation?: string
}

export const StudentAlertLocation: FC<StudentAlertLocationProps> = ({ error, initialLocation }) => {
  const t = useTranslations('student.alerts')
  const { data, isError, searchQuery, setSearchQuery } = useTerritories()
  const [selectedLocation, setSelectedLocation] = useState(initialLocation || '')
  const [showResults, setShowResults] = useState(false)
  const { setValue } = useFormContext<TCreateAlertRequest>()

  useEffect(() => {
    setSelectedLocation(initialLocation || '')
    setSearchQuery(initialLocation || '')
  }, [initialLocation, setSearchQuery])

  const handleInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    setSearchQuery(event.target.value)
    setShowResults(true)
    setSelectedLocation('')
  }

  const handleOnFocus = () => {
    if (!selectedLocation) {
      setSearchQuery('')
      setShowResults(true)
    }
  }

  const handleClick = (field: 'cityId' | 'academyId' | 'departmentId', item: TCity | TAcademyOrDepartment) => {
    setSearchQuery(item.name)
    setSelectedLocation(item.name)
    setShowResults(false)
    setValue(field, item.id)
  }

  // Les trois listes (villes, départements, académies) sont aplaties en une seule séquence :
  // le motif combobox exige un ordre unique de parcours au clavier (RGAA 7.3).
  const suggestions: TLocationSuggestion[] = [
    ...(data?.cities ?? []).map((item: TCity) => ({
      field: 'cityId' as const,
      item,
      icon: 'ri-map-pin-2-fill',
      label: `${item.name} (${item.departmentCode})`,
    })),
    ...(data?.departments ?? []).map((item: TAcademyOrDepartment) => ({
      field: 'departmentId' as const,
      item,
      icon: 'ri-road-map-line',
      label: item.name,
    })),
    ...(data?.academies ?? []).map((item: TAcademyOrDepartment) => ({
      field: 'academyId' as const,
      item,
      icon: 'ri-government-line',
      label: item.name,
    })),
  ]

  const isOpen = suggestions.length > 0 && showResults && !!searchQuery && !selectedLocation
  const { inputProps, listboxProps, getOptionProps, activeIndex, announcement } = useCombobox<TLocationSuggestion>({
    id: 'alerte-localisation',
    items: suggestions,
    isOpen,
    onSelect: (suggestion) => handleClick(suggestion.field, suggestion.item),
    onClose: () => setShowResults(false),
  })

  return (
    <div className={styles.container}>
      <Input
        classes={{ root: styles.input }}
        label={t('locationLabel')}
        hintText={t('locationHint')}
        iconId="ri-map-pin-line"
        nativeInputProps={{
          onFocus: handleOnFocus,
          onChange: handleInputChange,
          value: searchQuery,
          autoComplete: 'address-level2',
          ...inputProps,
        }}
        state={error || isError ? 'error' : 'default'}
        stateRelatedMessage={error}
      />

      <LiveRegion message={announcement} />

      {isOpen && (
        <div className={styles.resultsContainer}>
          <ul className={styles.list} {...listboxProps}>
            {suggestions.map((suggestion, index) => (
              <li
                className={clsx(styles.item, index === activeIndex && styles.itemActive)}
                key={`${suggestion.field}-${suggestion.item.id}`}
                {...getOptionProps(index)}
              >
                <span className={clsx(styles.icon, suggestion.icon)} aria-hidden="true" />
                {suggestion.label}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

type TLocationSuggestion = {
  field: 'cityId' | 'academyId' | 'departmentId'
  item: TCity | TAcademyOrDepartment
  icon: string
  label: string
}
