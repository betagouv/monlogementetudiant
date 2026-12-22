'use client'

import Button from '@codegouvfr/react-dsfr/Button'
import SideMenu from '@codegouvfr/react-dsfr/SideMenu'
import clsx from 'clsx'
import { useTranslations } from 'next-intl'
import { useEffect, useState } from 'react'
import styles from './prepare-budget-sidemenu.module.css'

export const PrepareBudgetSidemenu = () => {
  const t = useTranslations('prepareBudget.sideMenu')
  const [activeSection, setActiveSection] = useState('definir-vos-ressources-mensuelles')

  useEffect(() => {
    const sections = [
      'definir-vos-ressources-mensuelles',
      'identifier-vos-charges-fixes',
      'estimer-vos-depenses-variables',
      'anticiper-les-depenses-exceptionnelles',
      'aides-a-ne-pas-oublier',
    ]

    const observers = sections.map((sectionId) => {
      const element = document.getElementById(sectionId)
      if (!element) return null

      const observer = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              setActiveSection(sectionId)
            }
          })
        },
        {
          threshold: 0.3,
          rootMargin: '-20% 0px -20% 0px',
        },
      )

      observer.observe(element)
      return observer
    })

    return () => {
      observers.forEach((observer) => observer?.disconnect())
    }
  }, [])

  const items = [
    {
      isActive: activeSection === 'definir-vos-ressources-mensuelles',
      linkProps: {
        href: '#definir-vos-ressources-mensuelles',
      },
      text: t('items.monthlyResources'),
    },
    {
      isActive: activeSection === 'identifier-vos-charges-fixes',
      linkProps: {
        href: '#identifier-vos-charges-fixes',
      },
      text: t('items.fixedCharges'),
    },
    {
      isActive: activeSection === 'estimer-vos-depenses-variables',
      linkProps: {
        href: '#estimer-vos-depenses-variables',
      },
      text: t('items.variableExpenses'),
    },
    {
      isActive: activeSection === 'anticiper-les-depenses-exceptionnelles',
      linkProps: {
        href: '#anticiper-les-depenses-exceptionnelles',
      },
      text: t('items.exceptionalExpenses'),
    },
    {
      isActive: activeSection === 'aides-a-ne-pas-oublier',
      linkProps: {
        href: '#aides-a-ne-pas-oublier',
      },
      text: t('items.aids'),
    },
  ]

  return (
    <div className={clsx('fr-col-md-4', styles.sideMenuContainer)}>
      <SideMenu
        className={clsx('fr-px-4w', 'fr-py-5w', styles.sideMenu)}
        align="left"
        classes={{
          inner: styles.innerMenu,
          title: styles.title,
        }}
        burgerMenuButtonText={t('title')}
        items={items}
        title={t('title').toUpperCase()}
      />
      <div className="fr-hidden fr-unhidden-sm">
        <hr className="fr-mx-4w fr-mb-3w" />
        <div className="fr-px-4w">
          <Button priority="secondary" iconId="ri-calculator-line" linkProps={{ href: '/simuler-budget', target: '_self' }}>
            {t('calculator')}
          </Button>
        </div>
      </div>
    </div>
  )
}
