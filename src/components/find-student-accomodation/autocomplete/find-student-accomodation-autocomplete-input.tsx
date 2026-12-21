'use client'
import Input from '@codegouvfr/react-dsfr/Input'
import { useTranslations } from 'next-intl'
import { FC, useEffect, useRef, useState } from 'react'
import { tss } from 'tss-react'
import { FindStudentAccomodationAutocompleteResults } from '~/components/find-student-accomodation/autocomplete/find-student-accomodation-autocomplete-results'
import { GeolocationButton } from '~/components/find-student-accomodation/geolocation-button'
import { useGeolocatedSearch } from '~/hooks/use-geolocated-search'
import { useTerritories } from '~/hooks/use-territories'

export const FindStudentAccomodationAutocompleteInput: FC<{ location?: string }> = ({ location }) => {
  const t = useTranslations('findAccomodation')
  const { classes } = useStyles()

  const { data, isError, searchQuery, setSearchQuery } = useTerritories(200, location)
  const [isOpen, setIsOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!isOpen) return
    const handlePointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setIsOpen(false)
    }
    document.addEventListener('pointerdown', handlePointerDown)
    return () => document.removeEventListener('pointerdown', handlePointerDown)
  }, [isOpen])

  const handleInputChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    setSearchQuery(event.target.value)
    setIsOpen(true)
  }
  const handleBlur = (event: React.FocusEvent<HTMLDivElement>) => {
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setIsOpen(false)
  }
  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') setIsOpen(false)
  }
  const { locate, isLocating } = useGeolocatedSearch()

  return (
    <div ref={containerRef} className="fr-position-relative" onBlur={handleBlur} onKeyDown={handleKeyDown}>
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
        nativeInputProps={{
          placeholder: t('header.inputLabel'),
          onChange: handleInputChange,
          onFocus: () => setIsOpen(true),
          value: searchQuery,
        }}
        state={isError ? 'error' : 'default'}
      />

      {isOpen && data && <FindStudentAccomodationAutocompleteResults data={data} onSelect={() => setIsOpen(false)} />}
    </div>
  )
}

const useStyles = tss.create({
  input: {
    marginBottom: '0 !important',
  },
})
