'use client'

import { fr } from '@codegouvfr/react-dsfr'
import Button from '@codegouvfr/react-dsfr/Button'
import Input from '@codegouvfr/react-dsfr/Input'
import { createModal } from '@codegouvfr/react-dsfr/Modal'
import clsx from 'clsx'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { tss } from 'tss-react'
import { useDebounce } from 'use-debounce'
import { NewWindowHint } from '~/components/ui/new-window'
import { useRentSearch } from '~/hooks/use-rent-search'
import { trackEvent } from '~/lib/tracking'
import { TRentSearchResult } from '~/schemas/territories'

export const rentSearchModal = createModal({
  id: 'rent-search-modal',
  isOpenedByDefault: false,
})

interface RentSearchModalProps {
  onApply?: (selectedCity: TRentSearchResult) => void
  onCancel?: () => void
}

export const RentSearchModal = ({ onApply, onCancel }: RentSearchModalProps) => {
  const t = useTranslations('rentSearchModal')
  const { classes } = useStyles()
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedCity, setSelectedCity] = useState<TRentSearchResult | null>(null)

  const [debouncedQuery] = useDebounce(searchQuery, 300)
  const { data, isLoading, error } = useRentSearch(debouncedQuery)

  const handleApply = () => {
    if (selectedCity && onApply) {
      trackEvent({
        category: 'Simulateur',
        action: 'estimation loyer',
        name: selectedCity.city,
      })
      onApply(selectedCity)
    }
    rentSearchModal.close()
  }

  const handleCancel = () => {
    setSearchQuery('')
    setSelectedCity(null)
    if (onCancel) {
      onCancel()
    }
    rentSearchModal.close()
  }

  const handleCitySelect = (city: TRentSearchResult) => {
    setSelectedCity(city)
    setSearchQuery(city.city)
  }

  return (
    <>
      <Button priority="tertiary no outline" className="fr-link fr-text--underline fr-text--sm" {...rentSearchModal.buttonProps}>
        {t('trigger')}
      </Button>

      <rentSearchModal.Component
        title={
          <>
            <span className={clsx(classes.icon, 'ri-building-line')} aria-hidden="true" />
            <span className="fr-text--bold"> {t('title')}</span>
          </>
        }
        titleAs="h2"
        size="large"
      >
        <div className={classes.container}>
          <div className="fr-mb-4w">
            <Input
              label={t('searchLabel')}
              hintText={t('searchHint')}
              iconId="ri-search-line"
              nativeInputProps={{
                value: searchQuery,
                onChange: (e) => setSearchQuery(e.target.value),
                placeholder: t('searchPlaceholder'),
              }}
            />
          </div>

          {error && (
            <div className="fr-alert fr-alert--error fr-mb-2w">
              <p>{t('error')}</p>
            </div>
          )}

          {debouncedQuery.length >= 2 && searchQuery !== selectedCity?.city && (
            <div className={classes.resultsContainer}>
              {isLoading ? (
                <div className="fr-p-2w">
                  <p>{t('loading')}</p>
                </div>
              ) : data?.cities.length === 0 ? (
                <div className="fr-p-2w">
                  <p>{t('noResults', { query: debouncedQuery })}</p>
                </div>
              ) : (
                <ul className={classes.cityList}>
                  {data?.cities.map((city) => (
                    <li key={city.city} className={classes.cityItem}>
                      <button
                        type="button"
                        className={`${classes.cityButton} ${selectedCity?.city === city.city ? classes.cityButtonSelected : ''}`}
                        onClick={() => handleCitySelect(city)}
                      >
                        <div className={classes.cityInfo}>
                          <span>{city.city}</span>
                          <span>{city.rentPerM2.toFixed(2)} € / m²</span>
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {selectedCity && (
            <div className="fr-flex fr-justify-content-space-between fr-align-items-center fr-py-4w fr-px-2w fr-border">
              <div className="fr-flex fr-direction-column fr-col-md-8">
                <span className="fr-text--md fr-mb-0">{t('averageRent')}</span>
                <span className="fr-text--xs fr-mb-0 fr-text-mention--grey">
                  {t.rich('source', {
                    link: (chunks) => (
                      <Link
                        href="https://www.data.gouv.fr/datasets/carte-des-loyers-indicateurs-de-loyers-dannonce-par-commune-en-2024/"
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {chunks}
                        <NewWindowHint />
                      </Link>
                    ),
                  })}
                </span>
              </div>
              <span className="fr-text--bold">{selectedCity.rentFor20M2.toFixed(2)} €</span>
            </div>
          )}
        </div>

        <div className="fr-flex fr-justify-content-end fr-flex-gap-2v fr-mt-2w">
          <Button priority="secondary" onClick={handleCancel}>
            {t('cancel')}
          </Button>
          <Button priority="primary" onClick={handleApply} disabled={!selectedCity}>
            {t('apply')}
          </Button>
        </div>
      </rentSearchModal.Component>
    </>
  )
}

const useStyles = tss.create({
  container: {
    display: 'flex',
    gap: '1rem',
    flexDirection: 'column',
    justifyContent: 'center',
  },
  resultsContainer: {
    marginBottom: '2rem',
    maxHeight: '300px',
    overflowY: 'auto',
    border: `1px solid ${fr.colors.decisions.border.default.grey.default}`,
    borderRadius: fr.spacing('1v'),
  },
  cityList: {
    listStyle: 'none',
    padding: 0,
    margin: 0,
  },
  cityItem: {
    borderBottom: `1px solid ${fr.colors.decisions.border.default.grey.default}`,
    '&:last-child': {
      borderBottom: 'none',
    },
  },
  cityButton: {
    width: '100%',
    padding: fr.spacing('2w'),
    border: 'none',
    backgroundColor: 'transparent',
    cursor: 'pointer',
    textAlign: 'left',
    transition: 'background-color 0.2s',
    '&:hover': {
      backgroundColor: fr.colors.decisions.background.default.grey.hover,
    },
  },
  cityButtonSelected: {
    backgroundColor: fr.colors.decisions.background.actionHigh.blueFrance.default,
    color: fr.colors.decisions.text.inverted.grey.default,
    '&:hover': {
      backgroundColor: fr.colors.decisions.background.actionHigh.blueFrance.hover,
    },
  },
  cityInfo: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    width: '100%',
  },
  icon: {
    ['::before']: {
      '--icon-size': '2rem',
    },
  },
})
