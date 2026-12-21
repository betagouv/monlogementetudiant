'use client'

import { FrCxArg } from '@codegouvfr/react-dsfr'
import clsx from 'clsx'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { FC } from 'react'
import { LiveRegion } from '~/components/ui/live-region'
import { TTerritories, TTerritory } from '~/schemas/territories'
import { useTRPCClient } from '~/server/trpc/client'
import styles from './find-student-accomodation-autocomplete-results.module.css'

interface FindStudentAccomodationAutocompleteResults {
  data: TTerritories
  onSelect?: () => void
}

const getCategoryKeySingular = (categoryKey: keyof TTerritories) => {
  const singular = {
    academies: 'academie',
    cities: 'ville',
    departments: 'departement',
  }
  return singular[categoryKey]
}

export const FindStudentAccomodationAutocompleteResults: FC<FindStudentAccomodationAutocompleteResults> = ({ data, onSelect }) => {
  const t = useTranslations('findAccomodation')
  const currentSearchParams = useSearchParams()
  const trpcClient = useTRPCClient()
  const categories = ['cities', 'academies', 'departments']

  const trackTerritorySelection = (categoryKey: keyof TTerritories, item: TTerritory) => {
    if (categoryKey === 'cities') {
      trpcClient.tracking.logSearch.mutate({ type: 'city', id: item.id }).catch(() => undefined)
    } else if (categoryKey === 'departments') {
      trpcClient.tracking.logSearch.mutate({ type: 'department', id: item.id }).catch(() => undefined)
    }
  }

  const getCategoryLabelAndIcon = (category: keyof TTerritories): { icon: FrCxArg; label: string } => {
    const labels = {
      academies: { icon: 'ri-bank-fill' as FrCxArg, label: t('autocomplete.categories.academies') },
      cities: { icon: 'ri-community-line' as FrCxArg, label: t('autocomplete.categories.cities') },
      departments: { icon: 'fr-icon-france-line' as FrCxArg, label: t('autocomplete.categories.departments') },
    }
    return labels[category]
  }

  if (!Object.keys(data).length) {
    return null
  }

  const suggestionsCount = categories.reduce(
    (total, category) => total + ((data[category as keyof TTerritories] as TTerritory[])?.length ?? 0),
    0,
  )

  return (
    <div className={styles.container} role="region" aria-label={t('autocomplete.suggestionsLabel')}>
      <LiveRegion message={suggestionsCount > 0 ? t('autocomplete.suggestionsCount', { count: suggestionsCount }) : ''} />
      <ul className={styles.list}>
        {categories.map((category) => {
          const categoryKey = category as keyof TTerritories
          const items = data[categoryKey] as TTerritory[]
          if (!items?.length) return null
          const { icon, label } = getCategoryLabelAndIcon(categoryKey)

          return (
            <li className={styles.category} key={category}>
              <span className={clsx(icon, styles.categoryItem)}>{label}</span>
              <ul className={styles.list}>
                {items.map((item: TTerritory) => {
                  const searchParams = new URLSearchParams()
                  const isAcademy = categoryKey === 'academies'

                  const paramsToPreserve = ['colocation', 'accessible', 'prix', 'crous', 'disponible']
                  paramsToPreserve.forEach((param) => {
                    const value = currentSearchParams.get(param)
                    if (value) searchParams.set(param, value)
                  })

                  if (isAcademy) {
                    searchParams.set('academie', item.id.toString())
                  }
                  return (
                    <li className={styles.item} key={item.id}>
                      <Link
                        className={styles.itemLink}
                        role="option"
                        href={{
                          pathname: `/trouver-un-logement-etudiant/${getCategoryKeySingular(categoryKey)}/${item.slug}`,
                          search: searchParams.toString(),
                        }}
                        onClick={() => {
                          onSelect?.()
                          trackTerritorySelection(categoryKey, item)
                        }}
                      >
                        {item.name}
                        {'departmentCode' in item && item.departmentCode ? <>&nbsp;({item.departmentCode})</> : null}
                      </Link>
                    </li>
                  )
                })}
              </ul>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
