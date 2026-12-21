'use client'

import { useTranslations } from 'next-intl'
import { parseAsBoolean, parseAsInteger, useQueryStates } from 'nuqs'
import { FC } from 'react'
import { ToggleSwitch } from '~/components/ui/toggle-switch'
import { trackEvent } from '~/lib/tracking'
import styles from './find-student-coliving-accomodation.module.css'

type FindStudentColivingAccomodationSwitchProps = {
  widget?: boolean
}

export const FindStudentColivingAccomodationSwitch: FC<FindStudentColivingAccomodationSwitchProps> = ({ widget = false }) => {
  const [queryStates, setQueryStates] = useQueryStates({
    colocation: parseAsBoolean,
    page: parseAsInteger,
    crous: parseAsBoolean,
  })
  const t = useTranslations('findAccomodation')

  const handleChange = (value: boolean) => {
    trackEvent({ category: 'Recherche', action: 'filtre colocation', name: value ? 'active' : 'inactive' })
    setQueryStates({ colocation: value, page: 1 })
  }

  return (
    <ToggleSwitch
      classes={{ label: styles.label }}
      inputTitle="coliving"
      description={t('header.sharedDescription')}
      showCheckedHint={false}
      label={t('header.shared')}
      labelPosition="right"
      checked={!!queryStates.colocation}
      disabled={widget && !!queryStates.crous}
      onChange={handleChange}
    />
  )
}
