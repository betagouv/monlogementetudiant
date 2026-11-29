'use client'

import { useTranslations } from 'next-intl'
import { useEffect } from 'react'

/**
 * Compléments d'accessibilité du Header DSFR, dont le balisage n'est pas paramétrable
 * depuis `@codegouvfr/react-dsfr` :
 * - RGAA 7.1 : le bouton « Menu » (mobile) expose son état via `aria-expanded`, synchronisé
 *   avec l'attribut `data-fr-opened` que le JS DSFR met à jour à l'ouverture/fermeture ;
 * - RGAA 9.2 : les liens d'outils (FAQ, alertes, connexion…) sont exposés comme zones de
 *   navigation, en version bureau (« Outils ») et dans le menu mobile (« Menu mobile »).
 */
export const HeaderA11y = () => {
  const t = useTranslations('header.a11y')
  const toolsLabel = t('toolsNavigation')
  const mobileLabel = t('mobileNavigation')

  useEffect(() => {
    const headers = document.querySelectorAll<HTMLElement>('header.fr-header')
    const observers: MutationObserver[] = []

    for (const header of headers) {
      for (const tools of header.querySelectorAll<HTMLElement>('.fr-header__tools-links')) {
        tools.setAttribute('role', 'navigation')
        tools.setAttribute('aria-label', toolsLabel)
      }
      for (const menuLinks of header.querySelectorAll<HTMLElement>('.fr-header__menu-links')) {
        menuLinks.setAttribute('role', 'navigation')
        menuLinks.setAttribute('aria-label', mobileLabel)
      }

      for (const button of header.querySelectorAll<HTMLButtonElement>('.fr-btn--menu[aria-controls]')) {
        const sync = () => button.setAttribute('aria-expanded', button.getAttribute('data-fr-opened') === 'true' ? 'true' : 'false')
        sync()
        const observer = new MutationObserver(sync)
        observer.observe(button, { attributes: true, attributeFilter: ['data-fr-opened'] })
        observers.push(observer)
      }
    }

    return () => {
      for (const observer of observers) observer.disconnect()
    }
  }, [toolsLabel, mobileLabel])

  return null
}
