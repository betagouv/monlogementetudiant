'use client'

import Button from '@codegouvfr/react-dsfr/Button'
import { useTranslations } from 'next-intl'
import { FC } from 'react'
import { type CalculationResult } from '~/components/helps-simulator/results/aid-calculator'
import { AidCard } from '~/components/helps-simulator/results/aid-card'
import { useTabs } from '~/hooks/use-tabs'

export type AidsResultsView = 'eligible' | 'ineligible'

interface AidsResultsViewProps {
  results: CalculationResult
  view: AidsResultsView
  onViewChange: (view: AidsResultsView) => void
}

export const AidsResults: FC<AidsResultsViewProps> = ({ results, view, onViewChange }) => {
  const t = useTranslations('simulator.results.aids')

  const eligibleAids = results.aids.filter((aid) => aid.isEligible)
  const ineligibleAids = results.aids.filter((aid) => !aid.isEligible)

  const displayedAids = view === 'eligible' ? eligibleAids : ineligibleAids
  const eligibleLabel = t('eligibleCount', { count: eligibleAids.length })
  const ineligibleLabel = t('ineligibleCount', { count: ineligibleAids.length })

  const tabs: { value: AidsResultsView; label: string }[] = [
    { value: 'eligible', label: eligibleLabel },
    { value: 'ineligible', label: ineligibleLabel },
  ]
  const { getTabProps, getPanelProps } = useTabs({
    tabs: tabs.map((tab) => tab.value),
    activeTab: view,
    onTabChange: onViewChange,
    sharedPanel: true,
  })

  return (
    <div className="fr-flex fr-direction-column">
      <div className="fr-flex fr-justify-content-center fr-mb-2w" role="tablist" aria-label={t('tabsLabel')}>
        {tabs.map((tab) => {
          const { ref, ...tabProps } = getTabProps(tab.value)
          return (
            <Button
              key={tab.value}
              priority={view === tab.value ? 'secondary' : 'tertiary'}
              className={view === tab.value ? 'fr-text--bold' : undefined}
              onClick={() => onViewChange(tab.value)}
              nativeButtonProps={tabProps}
              ref={ref}
            >
              {tab.label}
            </Button>
          )
        })}
      </div>

      <div className="fr-pt-3w" {...getPanelProps(view)}>
        {/* <h2> : sur la page « Mes aides au logement », ce titre suit directement le <h1> (RGAA 9.1).
            Les cartes d'aide qu'il introduit restent en <h3>. */}
        <h2 className="fr-h5 fr-mb-3w">{view === 'eligible' ? eligibleLabel : ineligibleLabel}</h2>
        {view === 'eligible' && (
          <div className="fr-flex fr-direction-column">
            <span className="fr-text--bold">{t('disclaimerTitle')}</span>
            <span className="fr-text--sm">{t('disclaimerSubtitle')}</span>
          </div>
        )}
        {displayedAids.length > 0 ? (
          <div className="fr-flex fr-direction-column fr-flex-gap-4v">
            {displayedAids.map((aid) => (
              <AidCard key={aid.id} aid={aid} />
            ))}
          </div>
        ) : (
          <p className="fr-text--sm">{view === 'eligible' ? t('emptyEligible') : t('emptyIneligible')}</p>
        )}
      </div>
    </div>
  )
}
