'use client'
import Input from '@codegouvfr/react-dsfr/Input'
import { useTranslations } from 'next-intl'
import { FC } from 'react'
import { tss } from 'tss-react'
import { FindStudentAccomodationAutocompleteResults } from '~/components/find-student-accomodation/autocomplete/find-student-accomodation-autocomplete-results'
import { GeolocationButton } from '~/components/find-student-accomodation/geolocation-button'
import { useGeolocatedSearch } from '~/hooks/use-geolocated-search'
import { useTerritories } from '~/hooks/use-territories'

export const FindStudentAccomodationAutocompleteInput: FC<{ location?: string }> = ({ location }) => {
  const t = useTranslations('findAccomodation')
  const { classes } = useStyles()

  const { data, isError, searchQuery, setSearchQuery } = useTerritories(200, location)
  const handleInputChange = (event: React.ChangeEvent<HTMLInputElement>) => setSearchQuery(event.target.value)
  const handleInputBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    e.preventDefault()
  }
  const { locate, isLocating } = useGeolocatedSearch()

  return (
    <div className="fr-position-relative">
      <Input
        classes={{ root: classes.input }}
        // L'étiquette reprend l'intitulé du placeholder (RGAA 11.2), restitué sans modifier l'affichage.
        label={
          <>
            {t('header.whereLabel')}
            <span className="fr-sr-only"> {t('header.inputLabel')}</span>
          </>
        }
        addon={<GeolocationButton onClick={locate} isLocating={isLocating} iconOnly />}
        nativeInputProps={{ placeholder: t('header.inputLabel'), onBlur: handleInputBlur, onChange: handleInputChange, value: searchQuery }}
        state={isError ? 'error' : 'default'}
      />

      {data && <FindStudentAccomodationAutocompleteResults data={data} />}
    </div>
  )
}

const useStyles = tss.create({
  input: {
    marginBottom: '0 !important',
  },
})
