'use client'

import { Input } from '@codegouvfr/react-dsfr/Input'
import { RadioButtons } from '@codegouvfr/react-dsfr/RadioButtons'
import clsx from 'clsx'
import { useTranslations } from 'next-intl'
import { FC, useEffect, useState } from 'react'
import { useFormContext } from 'react-hook-form'
import { type HelpSimulatorFormData } from '~/components/helps-simulator/help-simulator-schema'
import { LiveRegion } from '~/components/ui/live-region'
import { RequiredLabel } from '~/components/ui/required-mark'
import { useCombobox } from '~/hooks/use-combobox'
import { useSearchCities } from '~/hooks/use-search-cities'
import { TCity } from '~/schemas/territories'
import styles from './help-simulator-step-3.module.css'

export const HelpSimulatorStep3: FC = () => {
  const t = useTranslations('simulator.form.housing')
  const tAnswers = useTranslations('simulator.form.answers')
  const {
    register,
    setValue,
    watch,
    formState: { errors },
  } = useFormContext<HelpSimulatorFormData>()
  const [showResults, setShowResults] = useState(false)
  const { data, isError, searchQuery, setSearchQuery } = useSearchCities()
  const cityValue = watch('city')

  useEffect(() => {
    if (cityValue && !searchQuery) {
      setSearchQuery(cityValue)
    }
  }, [cityValue, searchQuery, setSearchQuery])

  const handleCityInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    setSearchQuery(event.target.value)
    setValue('city', event.target.value)
    setShowResults(true)
  }

  const handleCitySelect = (city: TCity) => {
    setValue('city', city.name)
    setSearchQuery(city.name)
    setShowResults(false)
  }

  const suggestions = data ?? []
  const isOpen = suggestions.length > 0 && showResults
  const { inputProps, listboxProps, getOptionProps, activeIndex, announcement } = useCombobox<TCity>({
    id: 'simulateur-ville',
    items: suggestions,
    isOpen,
    onSelect: handleCitySelect,
    onClose: () => setShowResults(false),
  })

  return (
    <>
      <div className={styles.autocompleteContainer}>
        <Input
          label={<RequiredLabel>{t('cityLabel')}</RequiredLabel>}
          state={errors.city ? 'error' : isError ? 'error' : undefined}
          stateRelatedMessage={errors.city?.message}
          nativeInputProps={{
            ...register('city'),
            onChange: handleCityInputChange,
            value: searchQuery,
            autoComplete: 'address-level2',
            required: true,
            ...inputProps,
          }}
        />
        <LiveRegion message={announcement} />
        {isOpen && (
          <div className={styles.resultsContainer}>
            <ul className={styles.resultsList} {...listboxProps}>
              {suggestions.map((city: TCity, index: number) => (
                <li
                  key={city.id}
                  className={clsx(styles.resultItem, index === activeIndex && styles.resultItemActive)}
                  {...getOptionProps(index)}
                >
                  {city.name} {city.departmentCode ? `(${city.departmentCode})` : ''}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <RadioButtons
        legend={<RequiredLabel>{t('guarantorLegend')}</RequiredLabel>}
        hintText={t('guarantorHint')}
        name="hasGuarantor"
        state={errors.hasGuarantor ? 'error' : undefined}
        stateRelatedMessage={errors.hasGuarantor?.message}
        options={[
          {
            label: tAnswers('yes'),
            nativeInputProps: {
              ...register('hasGuarantor'),
              value: 'yes',
              'aria-required': true,
            },
          },
          {
            label: tAnswers('no'),
            nativeInputProps: {
              ...register('hasGuarantor'),
              value: 'no',
              'aria-required': true,
            },
          },
          {
            label: tAnswers('unknown'),
            nativeInputProps: {
              ...register('hasGuarantor'),
              value: 'unknown',
              'aria-required': true,
            },
          },
        ]}
      />
    </>
  )
}
