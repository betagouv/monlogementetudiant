'use client'

import clsx from 'clsx'
import { useTranslations } from 'next-intl'
import { FC } from 'react'
import { type CalculationResult } from '~/components/helps-simulator/results/aid-calculator'
import { ZONE_LABEL_KEYS } from '~/components/helps-simulator/results/zone-utils'
import styles from './help-simulator-header-results.module.css'

interface AidsLocalisationInfoProps {
  results: CalculationResult
  city?: string
}

export const AidsLocalisationInfo: FC<AidsLocalisationInfoProps> = ({ results, city }) => {
  const t = useTranslations('simulator.results.localisation')
  const tResults = useTranslations('simulator.results')

  return (
    <>
      <div className="fr-flex fr-align-items-center fr-mb-3w">
        <div className="fr-flex fr-flex-gap-2v">
          <span className="fr-text--bold fr-text--sm fr-mb-0">{t('label')}</span>
          <span className={clsx('fr-text--sm fr-mb-0', styles.localisationContainer)}>
            {city || tResults(`zones.${ZONE_LABEL_KEYS[results.zone]}`)}
          </span>
        </div>
      </div>

      {results.localAids.length > 0 && (
        <div className="fr-flex fr-align-items-center fr-flex-gap-2v fr-border-top fr-pt-3w">
          <span className="ri-information-line" aria-hidden="true" />
          <span>
            {t.rich('localAidsInfo', {
              name: results.localAids.map((aid) => tResults(`localAids.${aid}`)).join(', '),
              strong: (chunks) => <strong className={styles.localAidName}>{chunks}</strong>,
            })}
          </span>
        </div>
      )}
    </>
  )
}
