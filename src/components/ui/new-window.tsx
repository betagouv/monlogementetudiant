'use client'

import { useTranslations } from 'next-intl'
import { FC } from 'react'

/**
 * RGAA 6.1 — toute ouverture de nouvelle fenêtre doit être signalée dans le nom accessible du lien.
 * Un attribut title seul ne suffit pas : quand le lien a un intitulé, c'est lui qui est restitué.
 *
 * Deux façons de le faire, selon ce que le composant permet :
 * - <NewWindowHint /> quand on maîtrise le contenu du lien (mention lue, non affichée) ;
 * - un aria-label construit avec la clé `accessibility.linkNewWindow` et reprenant l'intitulé visible,
 *   par exemple avec les `linkProps` du DSFR :
 *   `'aria-label': t('accessibility.linkNewWindow', { label: 'Consulter l’offre' })`.
 *
 * Attention : le DSFR ouvre d'office en nouvelle fenêtre tout `linkProps.href` absolu (http…), même sans
 * `target`. Un lien vers le WordPress (`wpUrl`) doit donc soit porter `target: '_self'`, soit cet aria-label.
 */
export const NewWindowHint: FC = () => {
  const t = useTranslations('accessibility')

  return <span className="fr-sr-only"> ({t('newWindow')})</span>
}
