'use client'

import Link from 'next/link'
import { FC } from 'react'
import { TCity } from '~/schemas/territories'
import { wpCityUrl } from '~/utils/wp-redirect'
import styles from './cities-autocomplete-results.module.css'

interface AutocompleteResultsProps {
  data: TCity[]
}

export const CitiesAutocompleteResults: FC<AutocompleteResultsProps> = ({ data }) => {
  return (
    <div className={styles.container}>
      <ul className={styles.list}>
        {data.map((item: TCity) => (
          <li className={styles.item} key={item.id}>
            <Link className={styles.itemLink} href={wpCityUrl(item.name)}>
              {item.name}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
