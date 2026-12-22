'use client'

import { Breadcrumb } from '@codegouvfr/react-dsfr/Breadcrumb'
import { useLocale, useTranslations } from 'next-intl'
import { parseAsBoolean, useQueryState } from 'nuqs'
import { FC } from 'react'
import { formatCityWithPreposition } from '~/utils/french-contraction'
import styles from './find-student-accommodation-title.module.css'

interface FindStudentAccommodationTitleProps {
  location: string | undefined
}

export const FindStudentAccommodationTitle: FC<FindStudentAccommodationTitleProps> = ({ location }) => {
  const t = useTranslations('findAccomodation')
  const locale = useLocale()

  const [mapSearch] = useQueryState('recherche-par-carte', parseAsBoolean.withDefault(false))
  const title =
    location && !mapSearch ? t('titleWithLocation', { locationFormatted: formatCityWithPreposition(locale, 'à', location) }) : t('title')

  return (
    <>
      <Breadcrumb currentPageLabel={title} homeLinkProps={{ href: '/' }} segments={[]} classes={{ root: 'fr-mt-0 fr-mb-2w fr-pt-4w' }} />
      <h1 className={styles.title}>{title}</h1>
    </>
  )
}
