'use client'

import clsx from 'clsx'
import { FC, HTMLAttributes, LiHTMLAttributes } from 'react'
import { TCity } from '~/schemas/territories'
import styles from './find-student-accommodations-cities-autocomplete-results.module.css'

interface AutocompleteResultsProps {
  data: TCity[]
  /** Fourni par useCombobox : rôle et identifiant de la liste. */
  listboxProps: HTMLAttributes<HTMLUListElement>
  /** Fourni par useCombobox : rôle, identifiant, état sélectionné et activation de chaque option. */
  getOptionProps: (index: number) => LiHTMLAttributes<HTMLLIElement>
  /** Option désignée par aria-activedescendant, à mettre en évidence visuellement. */
  activeIndex: number
}

export const FindStudentAccommodationCitiesAutocompleteResults: FC<AutocompleteResultsProps> = ({
  data,
  listboxProps,
  getOptionProps,
  activeIndex,
}) => {
  return (
    <div className={styles.container}>
      <ul className={styles.list} {...listboxProps}>
        {data.map((item: TCity, index) => (
          <li key={item.id} className={clsx(styles.item, index === activeIndex && styles.itemActive)} {...getOptionProps(index)}>
            {item.name}
          </li>
        ))}
      </ul>
    </div>
  )
}
