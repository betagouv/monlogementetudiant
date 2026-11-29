'use client'

import { useEffect } from 'react'

/**
 * RGAA 6.1 — les liens du Footer DSFR dont le balisage n'est pas paramétrable (sites
 * gouvernementaux, licence etalab) signalent l'ouverture d'une nouvelle fenêtre par un
 * simple title, ignoré au profit de l'intitulé du lien. On reporte ce title en aria-label.
 */
export const FooterA11y = () => {
  useEffect(() => {
    for (const link of document.querySelectorAll<HTMLAnchorElement>('footer.fr-footer a[target="_blank"][title]:not([aria-label])')) {
      const title = link.getAttribute('title')
      if (title) link.setAttribute('aria-label', title)
    }
  }, [])

  return null
}
