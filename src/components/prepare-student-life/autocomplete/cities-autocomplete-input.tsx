'use client'

import Input from '@codegouvfr/react-dsfr/Input'
import clsx from 'clsx'
import { useTranslations } from 'next-intl'
import { FC } from 'react'
import { CitiesAutocompleteResults } from '~/components/prepare-student-life/autocomplete/cities-autocomplete-results'
import { useSearchCities } from '~/hooks/use-search-cities'
import styles from './cities-autocomplete-input.module.css'

export const CitiesAutocompleteInput: FC = () => {
  const t = useTranslations('prepareStudentLife')
  const { data, isError, searchQuery, setSearchQuery } = useSearchCities()
  const handleInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    setSearchQuery(event.target.value)
  }

  return (
    <div className={clsx('fr-position-relative', styles.container)}>
      <Input
        classes={{ root: 'fr-mb-0' }}
        label={t('city')}
        iconId="ri-search-line"
        nativeInputProps={{ onChange: handleInputChange, value: searchQuery }}
        state={isError ? 'error' : 'default'}
      />

      {data && <CitiesAutocompleteResults data={data} />}
    </div>
  )
}
