'use client'

import { KeyboardEvent, useId, useRef } from 'react'

type UseTabsParams<T extends string> = {
  tabs: readonly T[]
  activeTab: T
  onTabChange: (tab: T) => void
  /** Un seul panneau dont le contenu change selon l'onglet actif (au lieu d'un panneau par onglet). */
  sharedPanel?: boolean
}

/**
 * Motif ARIA « tabs » (RGAA 7.1 / 7.3) : rôles tablist/tab/tabpanel, aria-selected, aria-controls,
 * focus itinérant et navigation aux flèches, Début et Fin.
 */
export const useTabs = <T extends string>({ tabs, activeTab, onTabChange, sharedPanel = false }: UseTabsParams<T>) => {
  const baseId = useId()
  const tabRefs = useRef<Partial<Record<T, HTMLButtonElement | null>>>({})

  const tabId = (tab: T) => `${baseId}-tab-${tab}`
  const panelId = (tab: T) => (sharedPanel ? `${baseId}-panel` : `${baseId}-panel-${tab}`)

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const index = tabs.indexOf(activeTab)
    const targetIndex = (() => {
      switch (event.key) {
        case 'ArrowRight':
          return (index + 1) % tabs.length
        case 'ArrowLeft':
          return (index - 1 + tabs.length) % tabs.length
        case 'Home':
          return 0
        case 'End':
          return tabs.length - 1
        default:
          return null
      }
    })()
    if (targetIndex === null) return
    event.preventDefault()
    const target = tabs[targetIndex]
    onTabChange(target)
    tabRefs.current[target]?.focus()
  }

  const getTabProps = (tab: T) => {
    const selected = tab === activeTab
    return {
      id: tabId(tab),
      role: 'tab',
      type: 'button',
      'aria-selected': selected,
      'aria-controls': panelId(tab),
      tabIndex: selected ? 0 : -1,
      onKeyDown,
      ref: (element: HTMLButtonElement | null) => {
        tabRefs.current[tab] = element
      },
    } as const
  }

  const getPanelProps = (tab: T) =>
    ({
      id: panelId(tab),
      role: 'tabpanel',
      'aria-labelledby': tabId(tab),
      tabIndex: 0,
    }) as const

  return { getTabProps, getPanelProps }
}
