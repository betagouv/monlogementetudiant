'use client'

import MainNavigation, { MainNavigationProps } from '@codegouvfr/react-dsfr/MainNavigation'
import { usePathname, useSearchParams } from 'next/navigation'
import { useTranslations } from 'next-intl'
import { FC } from 'react'
import type { EOwnerContactMode } from '~/enums/owner-contact-mode'
import { shouldShowContactsTab } from '~/utils/contacts-tab-visibility'
import { buildHref } from '~/utils/preserve-query-params'
import styles from './navigation.module.css'

export const WorkspaceHeaderNavigation: FC<{
  contactMode: EOwnerContactMode
  canManageUsers?: boolean
  canManageResidences?: boolean
  showScholarshipSurvey?: boolean
  showPlacementSurvey?: boolean
  canManageApplications?: boolean
  hasApplicationScope?: boolean
  isAdmin?: boolean
}> = ({
  contactMode,
  canManageUsers = false,
  canManageResidences = false,
  showScholarshipSurvey = false,
  showPlacementSurvey = false,
  canManageApplications = false,
  hasApplicationScope = true,
  isAdmin = false,
}) => {
  const t = useTranslations('navigation.workspace')
  const pathname = usePathname()
  const searchParams = useSearchParams()

  const items: MainNavigationProps.Item[] = [
    {
      isActive: pathname === '/bailleur/tableau-de-bord',
      linkProps: {
        href: buildHref('/bailleur/tableau-de-bord', searchParams),
        target: '_self',
      },
      text: t('dashboard'),
    },
    // Sans l'autorisation, chaque section renvoie au tableau de bord : on n'affiche pas le lien.
    ...(canManageResidences
      ? [
          {
            isActive: pathname === '/bailleur/residences',
            linkProps: {
              href: buildHref('/bailleur/residences', searchParams),
              target: '_self' as const,
            },
            text: t('residences'),
          },
        ]
      : []),
    ...(showPlacementSurvey
      ? [
          {
            isActive: pathname === '/bailleur/enquete-logements-mle',
            linkProps: {
              href: buildHref('/bailleur/enquete-logements-mle', searchParams),
              target: '_self' as const,
            },
            text: t('placementSurvey'),
          },
        ]
      : []),
    ...(showScholarshipSurvey
      ? [
          {
            isActive: pathname === '/bailleur/enquete-boursiers',
            linkProps: {
              href: buildHref('/bailleur/enquete-boursiers', searchParams),
              target: '_self' as const,
            },
            text: t('scholarshipSurvey'),
          },
        ]
      : []),
    // En mode `none`, l'onglet présente le choix du mode de réception à tous les profils.
    ...(shouldShowContactsTab({ contactMode, isAdmin, canManageApplications, hasApplicationScope })
      ? [
          {
            isActive: pathname.startsWith('/bailleur/contacts'),
            linkProps: {
              href: buildHref('/bailleur/contacts', searchParams),
              target: '_self' as const,
            },
            text: t('contacts'),
          },
        ]
      : []),
    ...(canManageUsers
      ? [
          {
            isActive: pathname.startsWith('/bailleur/utilisateurs'),
            linkProps: {
              href: buildHref('/bailleur/utilisateurs', searchParams),
              target: '_self' as const,
            },
            text: t('users'),
          },
        ]
      : []),
    {
      isActive: pathname === '/bailleur/centre-d-aide',
      linkProps: {
        href: buildHref('/bailleur/centre-d-aide', searchParams),
        target: '_self',
      },
      text: t('helpCenter'),
    },
  ]

  return <MainNavigation classes={{ megaMenuCategory: styles.megaMenuCategory }} items={items} />
}
