import { Breadcrumb } from '@codegouvfr/react-dsfr/Breadcrumb'
import { Summary } from '@codegouvfr/react-dsfr/Summary'
import { Metadata } from 'next'
import { getTranslations } from 'next-intl/server'
import { wpUrl } from '~/utils/wp-redirect'
import styles from '../pages.module.css'

export const generateMetadata = async (): Promise<Metadata> => {
  const [tSiteMap, tMeta] = await Promise.all([getTranslations('siteMap'), getTranslations('metadata')])
  return { title: tSiteMap('title'), description: tMeta('siteMap.description') }
}

export default async function SiteMap() {
  const [t, breadcrumbT, tA11y] = await Promise.all([
    getTranslations('siteMap'),
    getTranslations('breadcrumbs'),
    getTranslations('accessibility'),
  ])
  return (
    <div className="fr-container">
      <Breadcrumb
        currentPageLabel={breadcrumbT('sitemap')}
        homeLinkProps={{ href: '/' }}
        segments={[]}
        classes={{ root: 'fr-mt-0 fr-mb-2w fr-pt-4w' }}
      />

      <div className={styles.borderBottom}>
        <h1>{t('title')}</h1>
        <p>
          {t('lastUpdate')} <span className="fr-text--bold">01/01/25</span>
        </p>
      </div>
      <div className="fr-py-3w">
        <Summary
          links={[
            {
              linkProps: {
                href: '/',
              },
              text: t('links.home'),
            },
            {
              linkProps: {
                href: '/simuler-mes-aides-au-logement',
              },
              text: t('links.simulation'),
            },
            {
              linkProps: {
                href: wpUrl('/'),
                target: '_blank',
                rel: 'noopener noreferrer',
                'aria-label': tA11y('linkNewWindow', { label: t('links.prepareStudentLife') }),
              },
              text: t('links.prepareStudentLife'),
            },
            {
              linkProps: {
                href: '/trouver-un-logement-etudiant',
              },
              text: t('links.findAccomodation'),
            },
            {
              linkProps: {
                href: '/comprendre-les-disponibilites',
              },
              text: t('links.availabilityStatuses'),
            },
            {
              // Les mentions légales vivent sur le site éditorial, comme dans le pied de page.
              linkProps: {
                href: 'https://info.monlogementetudiant.beta.gouv.fr/mentions-legales/',
                target: '_blank',
                rel: 'noopener noreferrer',
                // RGAA 6.1 : l'ouverture dans une nouvelle fenêtre est restituée aux technologies d'assistance.
                'aria-label': tA11y('linkNewWindow', { label: t('links.legalMentions') }),
              },
              text: t('links.legalMentions'),
            },
            {
              linkProps: {
                href: wpUrl('/foire-aux-questions/'),
                target: '_blank',
                rel: 'noopener noreferrer',
                'aria-label': tA11y('linkNewWindow', { label: t('links.faq') }),
              },
              text: t('links.faq'),
            },
            {
              linkProps: {
                href: wpUrl('/partenariat/'),
                target: '_blank',
                rel: 'noopener noreferrer',
                'aria-label': tA11y('linkNewWindow', { label: t('links.landing') }),
              },
              text: t('links.landing'),
            },
            {
              linkProps: {
                href: '/plan-du-site',
              },
              text: t('title'),
            },
          ]}
        />
      </div>
    </div>
  )
}
