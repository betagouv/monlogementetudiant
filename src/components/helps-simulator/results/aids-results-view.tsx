'use client'

import Button from '@codegouvfr/react-dsfr/Button'
import { useTranslations } from 'next-intl'
import { FC, KeyboardEvent, useId, useRef } from 'react'
import { type CalculationResult } from '~/components/helps-simulator/results/aid-calculator'
import { AidCard } from '~/components/helps-simulator/results/aid-card'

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

  const baseId = useId()
  const tabIds: Record<AidsResultsView, string> = { eligible: `${baseId}-tab-eligible`, ineligible: `${baseId}-tab-ineligible` }
  const panelId = `${baseId}-panel`
  const tabRefs = useRef<Partial<Record<AidsResultsView, HTMLButtonElement | null>>>({})
  const tabs: { value: AidsResultsView; label: string }[] = [
    { value: 'eligible', label: eligibleLabel },
    { value: 'ineligible', label: ineligibleLabel },
  ]

  // RGAA 7.1 / 7.3 : onglets ARIA, les flèches gauche/droite (et Début/Fin) passent d'un onglet à l'autre.
  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const currentIndex = tabs.findIndex((tab) => tab.value === view)
    let nextIndex: number | null = null
    if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % tabs.length
    if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + tabs.length) % tabs.length
    if (event.key === 'Home') nextIndex = 0
    if (event.key === 'End') nextIndex = tabs.length - 1
    if (nextIndex === null) return
    event.preventDefault()
    const next = tabs[nextIndex].value
    onViewChange(next)
    tabRefs.current[next]?.focus()
  }

  return (
    <div className="fr-flex fr-direction-column">
      <div className="fr-flex fr-justify-content-center fr-mb-2w" role="tablist" aria-label={t('tabsLabel')}>
        {tabs.map((tab) => {
          const selected = view === tab.value
          return (
            <Button
              key={tab.value}
              priority={selected ? 'secondary' : 'tertiary'}
              onClick={() => onViewChange(tab.value)}
              nativeButtonProps={{
                id: tabIds[tab.value],
                role: 'tab',
                'aria-selected': selected,
                'aria-controls': panelId,
                tabIndex: selected ? 0 : -1,
                onKeyDown: handleTabKeyDown,
              }}
              ref={(element: HTMLButtonElement | null) => {
                tabRefs.current[tab.value] = element
              }}
            >
              {tab.label}
            </Button>
          )
        })}
      </div>

      <div className="fr-pt-3w" role="tabpanel" id={panelId} aria-labelledby={tabIds[view]}>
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
