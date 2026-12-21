'use client'

import { Tooltip } from '@codegouvfr/react-dsfr/Tooltip'
import { useTranslations } from 'next-intl'
import { parseAsBoolean, parseAsInteger, useQueryStates } from 'nuqs'
import { FC } from 'react'
import { ToggleSwitch } from '~/components/ui/toggle-switch'
import { trackEvent } from '~/lib/tracking'
import styles from './find-student-accessible-accomodation-switch.module.css'

type FindStudentAccessibleAccomodationSwitchProps = {
  widget?: boolean
}

export const FindStudentAccessibleAccomodationSwitch: FC<FindStudentAccessibleAccomodationSwitchProps> = ({ widget = false }) => {
  const [queryStates, setQueryStates] = useQueryStates({
    accessible: parseAsBoolean,
    page: parseAsInteger,
    crous: parseAsBoolean,
  })
  const t = useTranslations('findAccomodation')

  const handleChange = (value: boolean) => {
    trackEvent({ category: 'Recherche', action: 'filtre accessible', name: value ? 'active' : 'inactive' })
    setQueryStates({ accessible: value, page: 1 })
  }

  return (
    <ToggleSwitch
      classes={{ label: styles.label }}
      inputTitle="accessibility"
      description={t('header.tooltip.accessible')}
      showCheckedHint={false}
      label={
        <span className="fr-inline-flex fr-align-items-center fr-flex-gap-2v">
          {t('header.accessbility')}

          <Tooltip kind="click" title={t('header.tooltip.accessible')} />
        </span>
      }
      labelPosition="right"
      checked={!!queryStates.accessible}
      onChange={handleChange}
      disabled={widget && !!queryStates.crous}
    />
  )
}
