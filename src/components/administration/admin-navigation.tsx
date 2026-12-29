'use client'

import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import styles from '~/app/(authenticated)/administration/administration.module.css'
import { useAdminStats } from '~/hooks/use-admin-stats'
import { useAdminUser } from '~/hooks/use-admin-user'
import { FEATURES } from '~/lib/features'
import { useTRPC } from '~/server/trpc/client'

type NavItem = {
  label: string
  icon: string
  href: string
  badgeKey?: 'owners' | 'users' | 'ownerAccounts' | 'tickets'
}

type NavSection = {
  title: string
  items: NavItem[]
}

const navSections: NavSection[] = [
  {
    title: 'Navigation',
    items: [
      { label: 'Tableau de bord', icon: 'fr-icon-dashboard-3-line', href: '/administration/tableau-de-bord' },
      { label: 'Statistiques', icon: 'fr-icon-line-chart-line', href: '/administration/statistiques' },
      { label: 'Usage gestionnaires', icon: 'fr-icon-bar-chart-box-line', href: '/administration/gestionnaires-stats' },
      { label: 'Usage étudiants', icon: 'fr-icon-user-line', href: '/administration/usage-etudiants' },
      { label: 'Territoires', icon: 'fr-icon-map-pin-2-line', href: '/administration/territoires' },
      { label: 'Simulations', icon: 'fr-icon-calculator-line', href: '/administration/simulations' },
      { label: 'Logement social', icon: 'fr-icon-home-4-line', href: '/administration/logement-social' },
      { label: 'Suivi disponibilités', icon: 'fr-icon-refresh-line', href: '/administration/suivi-disponibilites' },
    ],
  },
  {
    title: 'Utilisateurs',
    items: [
      { label: 'Gestionnaires', icon: 'fr-icon-building-line', href: '/administration/bailleurs', badgeKey: 'owners' },
      {
        label: 'Comptes gestionnaires',
        icon: 'fr-icon-account-circle-line',
        href: '/administration/comptes-gestionnaires',
        badgeKey: 'ownerAccounts',
      },
      { label: 'Étudiants', icon: 'fr-icon-user-line', href: '/administration/utilisateurs', badgeKey: 'users' },
    ],
  },
  {
    title: 'Contenu',
    items: [
      { label: 'Résidences', icon: 'fr-icon-home-4-line', href: '/administration/residences' },
      { label: 'Candidatures', icon: 'fr-icon-file-text-line', href: '/administration/candidatures' },
      { label: 'Enquête boursiers', icon: 'fr-icon-survey-line', href: '/administration/enquete-boursiers' },
      { label: 'Enquête logements MLE', icon: 'fr-icon-survey-line', href: '/administration/enquete-logements-mle' },
      { label: 'Mise à jour annuelle', icon: 'fr-icon-calendar-line', href: '/administration/mise-a-jour-annuelle' },
      { label: 'Activation enquêtes', icon: 'ri-toggle-line', href: '/administration/activation-enquete' },
      ...(FEATURES.csvImport ? [{ label: 'Imports', icon: 'fr-icon-upload-2-line', href: '/administration/imports' }] : []),
    ],
  },
  {
    title: 'Système',
    items: [
      { label: 'Consommateurs', icon: 'ri-shield-keyhole-line', href: '/administration/consommateurs' },
      { label: 'Tâches planifiées', icon: 'fr-icon-time-line', href: '/administration/taches-planifiees' },
      { label: 'Journaux', icon: 'fr-icon-article-line', href: '/administration/journaux' },
      { label: 'Connexions', icon: 'fr-icon-lock-line', href: '/administration/connexions' },
      { label: 'Relances e-mail', icon: 'fr-icon-mail-send-line', href: '/administration/relances-email' },
      { label: 'Feedback', icon: 'fr-icon-questionnaire-line', href: '/administration/feedback' },
      { label: 'Tickets', icon: 'fr-icon-mail-line', href: '/administration/tickets', badgeKey: 'tickets' },
    ],
  },
]

const USER_DETAIL_PREFIX = '/administration/utilisateurs/'
const STUDENTS_HREF = '/administration/utilisateurs'
const OWNER_ACCOUNTS_HREF = '/administration/comptes-gestionnaires'

const extractUserIdFromUserDetail = (pathname: string): string | null => {
  if (!pathname.startsWith(USER_DETAIL_PREFIX)) return null
  const rest = pathname.slice(USER_DETAIL_PREFIX.length)
  if (!rest || rest === 'nouveau' || rest.includes('/')) return null
  return rest
}

export const AdminNavigation = () => {
  const pathname = usePathname()
  const trpc = useTRPC()
  const { data: stats } = useAdminStats()
  const { data: ticketCount } = useQuery(trpc.supportTickets.admin.count.queryOptions())

  const viewedUserId = extractUserIdFromUserDetail(pathname)
  const { data: viewedUser } = useAdminUser(viewedUserId)
  const viewedRoleIsBailleur = viewedUser?.role === 'owner' || viewedUser?.role === 'admin'

  const getBadgeValue = (key?: string) => {
    if (!key) return null
    if (key === 'tickets') return ticketCount ?? null
    if (!stats) return null
    if (key === 'owners') return stats.owners
    if (key === 'ownerAccounts') return stats.users.owners
    if (key === 'users') return stats.users.students
    return null
  }

  const isItemActive = (href: string) => {
    // Cas particulier: une URL /administration/utilisateurs/[id] active "Comptes gestionnaires"
    // si le user vu a le role owner/admin, sinon "Etudiants".
    if (viewedUserId && viewedUser) {
      if (href === STUDENTS_HREF) return !viewedRoleIsBailleur
      if (href === OWNER_ACCOUNTS_HREF) return viewedRoleIsBailleur
    }
    return pathname === href || pathname.startsWith(`${href}/`)
  }

  return (
    <aside className={styles.sidebar}>
      <nav className={styles.sidebarNav}>
        {navSections.map((section) => (
          <div key={section.title}>
            <div className={styles.navSectionTitle}>{section.title}</div>
            {section.items.map((item) => {
              const isActive = isItemActive(item.href)
              const badgeValue = getBadgeValue(item.badgeKey)
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={clsx('fr-link--no-underline', isActive ? styles.navItemActive : styles.navItem)}
                >
                  <span className={item.icon} aria-hidden="true" />
                  {item.label}
                  {badgeValue !== null && <span className={styles.navBadge}>{badgeValue}</span>}
                </Link>
              )
            })}
          </div>
        ))}
      </nav>
      <div className={styles.sidebarFooter}>
        <div className="fr-text--bold">Mon Logement Etudiant</div>
        <div>Administration</div>
      </div>
    </aside>
  )
}
