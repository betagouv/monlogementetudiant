'use client'

import clsx from 'clsx'
import { useTranslations } from 'next-intl'
import { useId, useState } from 'react'
import toggleStyles from '~/components/shared/equipments-toggle.module.css'
import { EQUIPMENTS, getEquipmentLabelKey } from '~/helpers/equipments'
import { useTabs } from '~/hooks/use-tabs'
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
  const { getTabProps, getPanelProps } = useTabs({
    tabs: categories.map((category) => category.key),
    activeTab: activeCategory,
    onTabChange: setActiveCategory,
  })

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
                {...getTabProps(category.key)}
                className={clsx(
                  'fr-btn fr-btn--sm',
                  isActive ? 'fr-btn--secondary fr-text--bold' : 'fr-btn--tertiary',
                  toggleStyles.equipmentsToggleButton,
                  isActive && toggleStyles.equipmentsToggleButtonActive,
                )}
                onClick={() => setActiveCategory(category.key)}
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
          <div key={category.key} {...getPanelProps(category.key)} hidden={activeCategory !== category.key}>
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
