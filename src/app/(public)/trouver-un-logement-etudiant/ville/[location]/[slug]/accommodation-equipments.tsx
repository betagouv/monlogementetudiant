'use client'

import clsx from 'clsx'
import { useTranslations } from 'next-intl'
import { KeyboardEvent, useId, useRef, useState } from 'react'
import toggleStyles from '~/components/shared/equipments-toggle.module.css'
import { EQUIPMENTS, getEquipmentLabelKey } from '~/helpers/equipments'
import { TAccomodationDetails } from '~/schemas/accommodations/accommodations'
import styles from './logement.module.css'

type AccommodationEquipmentsProps = {
  accommodation: TAccomodationDetails
}

const collectiveEquipments = EQUIPMENTS.filter((e) => e.category === 'collective')
const individualEquipments = EQUIPMENTS.filter((e) => e.category === 'individual')

type Category = 'collective' | 'individual'

export const AccommodationEquipments = ({ accommodation }: AccommodationEquipmentsProps) => {
  const t = useTranslations('accomodation')
  const id = useId()
  const tabRefs = useRef<Partial<Record<Category, HTMLButtonElement | null>>>({})
  const hasCollective = collectiveEquipments.some((e) => accommodation[e.key as keyof TAccomodationDetails])
  const hasIndividual = individualEquipments.some((e) => accommodation[e.key as keyof TAccomodationDetails])

  const defaultCategory: Category = hasCollective ? 'collective' : 'individual'
  const [activeCategory, setActiveCategory] = useState<Category>(defaultCategory)

  if (!hasCollective && !hasIndividual) return null

  const categories = [
    { key: 'collective' as const, label: t('equipments.categories.collective'), visible: hasCollective },
    { key: 'individual' as const, label: t('equipments.categories.individual'), visible: hasIndividual },
  ].filter((c) => c.visible)

  const titleId = `${id}-title`
  const tabId = (category: Category) => `${id}-tab-${category}`
  const panelId = (category: Category) => `${id}-panel-${category}`

  // RGAA 7.1 / 7.3 : navigation entre onglets aux flèches, Début et Fin (motif « tabs » ARIA).
  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const index = categories.findIndex((c) => c.key === activeCategory)
    const targetIndex = (() => {
      switch (event.key) {
        case 'ArrowRight':
          return (index + 1) % categories.length
        case 'ArrowLeft':
          return (index - 1 + categories.length) % categories.length
        case 'Home':
          return 0
        case 'End':
          return categories.length - 1
        default:
          return null
      }
    })()
    if (targetIndex === null) return
    event.preventDefault()
    const target = categories[targetIndex].key
    setActiveCategory(target)
    tabRefs.current[target]?.focus()
  }

  return (
    <div className={styles.section}>
      <div className="fr-flex fr-direction-column fr-flex-gap-2v fr-direction-sm-row fr-justify-content-md-space-between fr-align-items-md-center fr-mb-4w">
        <h3 id={titleId} className="fr-mb-0 fr-h4">
          {t('equipments.title')}
        </h3>
        <div className={toggleStyles.equipmentsToggle} role="tablist" aria-labelledby={titleId}>
          {categories.map((category) => {
            const isActive = activeCategory === category.key
            return (
              <button
                key={category.key}
                ref={(node) => {
                  tabRefs.current[category.key] = node
                }}
                id={tabId(category.key)}
                type="button"
                role="tab"
                aria-selected={isActive}
                aria-controls={panelId(category.key)}
                tabIndex={isActive ? 0 : -1}
                className={clsx(
                  'fr-btn fr-btn--sm',
                  isActive ? 'fr-btn--secondary fr-text--bold' : 'fr-btn--tertiary',
                  toggleStyles.equipmentsToggleButton,
                  isActive && toggleStyles.equipmentsToggleButtonActive,
                )}
                onClick={() => setActiveCategory(category.key)}
                onKeyDown={onTabKeyDown}
              >
                {category.label}
              </button>
            )
          })}
        </div>
      </div>

      {categories.map((category) => {
        const equipments = category.key === 'collective' ? collectiveEquipments : individualEquipments
        return (
          <div
            key={category.key}
            role="tabpanel"
            id={panelId(category.key)}
            aria-labelledby={tabId(category.key)}
            hidden={activeCategory !== category.key}
            tabIndex={0}
          >
            <ul className={styles.equipmentsGrid}>
              {equipments.map((equipment) => {
                const value = accommodation[equipment.key as keyof TAccomodationDetails]
                if (!value) return null

                const label = t(`equipments.items.${getEquipmentLabelKey(equipment, value)}`)

                return (
                  <li key={equipment.key}>
                    <span className={clsx(equipment.icon, 'fr-mr-1v')} aria-hidden="true" />
                    {label}
                  </li>
                )
              })}
            </ul>
          </div>
        )
      })}
    </div>
  )
}
