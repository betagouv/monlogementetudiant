'use client'

import Button from '@codegouvfr/react-dsfr/Button'
import Input from '@codegouvfr/react-dsfr/Input'
import { createModal } from '@codegouvfr/react-dsfr/Modal'
import clsx from 'clsx'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { useDebounce } from 'use-debounce'
import { NewWindowHint } from '~/components/ui/new-window'
import { useRentSearch } from '~/hooks/use-rent-search'
import { trackEvent } from '~/lib/tracking'
import { TRentSearchResult } from '~/schemas/territories'
import styles from './rent-search-modal.module.css'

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
            <span className={clsx(styles.icon, 'ri-building-line')} aria-hidden="true" />
            <span className="fr-text--bold"> {t('title')}</span>
          </>
        }
        titleAs="h2"
        size="large"
      >
        <div className="fr-flex fr-direction-column fr-justify-content-center fr-flex-gap-4v">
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
            <div className={clsx(styles.resultsContainer, 'fr-mb-4w fr-border fr-border-radius--4')}>
              {isLoading ? (
                <div className="fr-p-2w">
                  <p>{t('loading')}</p>
                </div>
              ) : data?.cities.length === 0 ? (
                <div className="fr-p-2w">
                  <p>{t('noResults', { query: debouncedQuery })}</p>
                </div>
              ) : (
                <ul className={styles.cityList}>
                  {data?.cities.map((city) => (
                    <li key={city.city} className={styles.cityItem}>
                      <button
                        type="button"
                        className={clsx(styles.cityButton, selectedCity?.city === city.city && styles.cityButtonSelected)}
                        onClick={() => handleCitySelect(city)}
                      >
                        <div className="fr-flex fr-justify-content-space-between fr-align-items-center fr-width-full">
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
