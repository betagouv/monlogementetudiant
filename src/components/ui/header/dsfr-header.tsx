'use client'

import { Display } from '@codegouvfr/react-dsfr/Display'
import { useIsModalOpen } from '@codegouvfr/react-dsfr/Modal/useIsModalOpen'
import clsx from 'clsx'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { FC, ReactNode, useEffect } from 'react'

/**
 * Header DSFR, repris de `@codegouvfr/react-dsfr/Header` (v1.32) et réduit à nos usages, pour
 * corriger son balisage à la source :
 * - RGAA 7.1 : le bouton « Menu » (mobile) expose son état via `aria-expanded` ;
 * - RGAA 9.2 : les liens d'outils sont regroupés dans un `<nav>` nommé, en version bureau
 *   (« Outils ») comme dans le menu mobile (« Menu mobile »).
 * - HTML valide : `aria-labelledby` du menu est posé au montage, le `div` ne recevant le rôle
 *   `dialog` du DSFR qu'à l'ouverture.
 */
type DsfrHeaderProps = {
  brandTop: ReactNode
  homeLinkProps: { href: string; title: string }
  serviceTitle?: ReactNode
  serviceTagline?: ReactNode
  navigation?: ReactNode
  quickAccessItems?: ReactNode[]
  className?: string
  id?: string
}

export const headerMenuModalIdPrefix = 'header-menu-modal'

export const DsfrHeader: FC<DsfrHeaderProps> = ({
  brandTop,
  homeLinkProps,
  serviceTitle,
  serviceTagline,
  navigation,
  quickAccessItems = [],
  className,
  id = 'fr-header',
}) => {
  const t = useTranslations('header.a11y')
  const menuModalId = `${headerMenuModalIdPrefix}-${id}`
  const menuButtonId = `${id}-menu-button`
  const isMenuOpen = useIsModalOpen({ id: menuModalId, isOpenedByDefault: false })
  const hasMenu = navigation !== undefined || quickAccessItems.length > 0

  useEffect(() => {
    document.getElementById(menuModalId)?.setAttribute('aria-labelledby', menuButtonId)
  }, [menuModalId, menuButtonId])

  const quickAccessNav = (usecase: 'desktop' | 'mobile') => (
    <nav aria-label={usecase === 'desktop' ? t('toolsNavigation') : t('mobileNavigation')}>
      <ul className="fr-btns-group">{quickAccessItems.map((item, i) => (item ? <li key={i}>{item}</li> : null))}</ul>
    </nav>
  )

  return (
    <>
      <Display />
      <header role="banner" id={id} className={clsx('fr-header', className)}>
        <div className="fr-header__body">
          <div className="fr-container">
            <div className="fr-header__body-row">
              <div className="fr-header__brand fr-enlarge-link">
                <div className="fr-header__brand-top">
                  <div className="fr-header__logo">
                    {serviceTitle !== undefined ? (
                      <p className="fr-logo">{brandTop}</p>
                    ) : (
                      <Link {...homeLinkProps}>
                        <p className="fr-logo">{brandTop}</p>
                      </Link>
                    )}
                  </div>
                  {hasMenu && (
                    <div className="fr-header__navbar">
                      <button
                        type="button"
                        className="fr-btn--menu fr-btn"
                        data-fr-opened="false"
                        aria-controls={menuModalId}
                        aria-expanded={isMenuOpen}
                        id={menuButtonId}
                        title={t('menu')}
                      >
                        {t('menu')}
                      </button>
                    </div>
                  )}
                </div>
                {serviceTitle !== undefined && (
                  <div className="fr-header__service">
                    <Link {...homeLinkProps}>
                      <p className="fr-header__service-title">{serviceTitle}</p>
                    </Link>
                    {serviceTagline !== undefined && <p className="fr-header__service-tagline">{serviceTagline}</p>}
                  </div>
                )}
              </div>
              {quickAccessItems.length > 0 && (
                <div className="fr-header__tools">
                  <div className="fr-header__tools-links">{quickAccessNav('desktop')}</div>
                </div>
              )}
            </div>
          </div>
        </div>
        {hasMenu && (
          <div className="fr-header__menu fr-modal" id={menuModalId}>
            <div className="fr-container">
              <button
                type="button"
                id={`${id}-mobile-overlay-button-close`}
                className="fr-btn--close fr-btn"
                aria-controls={menuModalId}
                title={t('close')}
              >
                {t('close')}
              </button>
              <div className="fr-header__menu-links">{quickAccessNav('mobile')}</div>
              {navigation}
            </div>
          </div>
        )}
      </header>
    </>
  )
}
