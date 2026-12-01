'use client'

import Button from '@codegouvfr/react-dsfr/Button'
import { useFormatter, useTranslations } from 'next-intl'
import { useState } from 'react'
import { type HelpSimulatorFormData } from '~/components/helps-simulator/help-simulator-schema'
import { calculateAllAids } from '~/components/helps-simulator/results/aid-calculator'
import { AidsLocalisationInfo } from '~/components/helps-simulator/results/aids-localisation-info'
import { AidsResults, type AidsResultsView } from '~/components/helps-simulator/results/aids-results-view'
import styles from './saved-simulation-results.module.css'
import { SimulationAnswersRecap } from './simulation-answers-recap'

interface SavedSimulationResultsProps {
  simulation: { inputs: HelpSimulatorFormData; simulatedAt: Date | null } | null
}

export const SavedSimulationResults = ({ simulation }: SavedSimulationResultsProps) => {
  const t = useTranslations('student.housingAid')
  const format = useFormatter()
  const [view, setView] = useState<AidsResultsView>('eligible')

  if (!simulation) {
    return (
      <div className="fr-flex fr-direction-column fr-align-items-center fr-flex-gap-3v fr-py-6w">
        <span className={`fr-icon-money-euro-circle-line ${styles.icon}`} aria-hidden="true" />
        <p className="fr-text--lg fr-mb-0 fr-text--center">{t('emptyState')}</p>
        <Button linkProps={{ href: '/simuler-mes-aides-au-logement' }} iconId="ri-arrow-right-line" iconPosition="right">
          {t('emptyCta')}
        </Button>
      </div>
    )
  }

  const { inputs, simulatedAt } = simulation
  const results = calculateAllAids(inputs)

  return (
    <div className="fr-flex fr-direction-column">
      {simulatedAt && (
        <p className="fr-text--sm fr-text-mention--grey fr-mb-2w">
          {t('simulatedAt', { date: format.dateTime(new Date(simulatedAt), { dateStyle: 'long' }) })}
        </p>
      )}
      <div className="boxShadow fr-p-3w fr-mb-4w">
        <AidsLocalisationInfo results={results} city={inputs.city} />
      </div>

      <SimulationAnswersRecap inputs={inputs} />

      <AidsResults results={results} view={view} onViewChange={setView} />

      <div className="fr-flex fr-justify-content-center fr-mt-4w">
        <Button priority="secondary" linkProps={{ href: '/simuler-mes-aides-au-logement' }} iconId="ri-refresh-line" iconPosition="left">
          {t('restartCta')}
        </Button>
      </div>
    </div>
  )
}
