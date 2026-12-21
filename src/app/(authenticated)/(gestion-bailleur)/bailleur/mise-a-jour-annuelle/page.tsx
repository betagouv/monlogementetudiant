import Badge from '@codegouvfr/react-dsfr/Badge'
import Breadcrumb from '@codegouvfr/react-dsfr/Breadcrumb'
import Button from '@codegouvfr/react-dsfr/Button'
import { DataVisualization } from '@codegouvfr/react-dsfr/picto'
import Tag from '@codegouvfr/react-dsfr/Tag'
import clsx from 'clsx'
import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import {
  ANNUAL_UPDATE_YEAR,
  getOwnerAnnualUpdateResidences,
  isAnnualUpdateActive,
  isResidenceUpToDate,
  summarizeAnnualUpdate,
} from '~/server/annual-update/service'
import { getAccommodationScope } from '~/server/bailleur/accommodation-scope'
import { getBailleurContext } from '~/server/bailleur/get-bailleur-context'
import { buildHref } from '~/utils/preserve-query-params'
import styles from './mise-a-jour-annuelle.module.css'

export const dynamic = 'force-dynamic'

type PageProps = {
  searchParams: Promise<{ ownerId?: string }>
}

export default async function AnnualUpdatePage({ searchParams }: PageProps) {
  if (!(await isAnnualUpdateActive())) notFound()
  const awaitedSearchParams = await searchParams
  const ctx = await getBailleurContext(awaitedSearchParams.ownerId)
  if (!ctx.hasPermission('manage_residences')) notFound()
  const [t, residences] = await Promise.all([
    getTranslations('bailleur.annualUpdate'),
    getAccommodationScope(ctx.session.user.id).then((scope) => getOwnerAnnualUpdateResidences(ctx.owner.id, scope)),
  ])
  const summary = summarizeAnnualUpdate(residences)
  const year = ANNUAL_UPDATE_YEAR

  return (
    <div className="fr-container fr-pb-12w">
      <Breadcrumb
        currentPageLabel={t('breadcrumbCurrent', { year })}
        segments={[{ label: t('breadcrumbDashboard'), linkProps: { href: buildHref('/bailleur/tableau-de-bord', awaitedSearchParams) } }]}
        classes={{ root: 'fr-mt-0 fr-mb-2w fr-pt-4w' }}
      />

      <div className="fr-flex fr-align-items-center fr-flex-gap-4v fr-mb-4w">
        <DataVisualization width={72} height={72} />
        <div>
          <h1 className="fr-mb-1v">{t('title')}</h1>
          <p className="fr-mb-0">{t('subtitle')}</p>
        </div>
      </div>

      <div className={clsx('fr-p-3w fr-p-md-6w', styles.card)}>
        <div
          className={clsx(
            'fr-flex fr-justify-content-space-between fr-align-items-center fr-flex-wrap fr-flex-gap-2v fr-pb-3w',
            styles.separator,
          )}
        >
          <h2 className="fr-h5 fr-mb-0">{t('residencesTitle')}</h2>
          <p className="fr-text--sm fr-text-mention--grey fr-mb-0">{t('progress', { upToDate: summary.upToDate, total: summary.total })}</p>
        </div>

        {residences.length === 0 && <p className="fr-pt-3w fr-mb-0">{t('noResidences')}</p>}

        <ul className={styles.list}>
          {residences.map((residence) => {
            const upToDate = isResidenceUpToDate(residence)
            const href = buildHref(`/bailleur/residences/${residence.slug}`, awaitedSearchParams)
            return (
              <li key={residence.id} className={clsx('fr-grid-row fr-grid-row--middle fr-py-3w', styles.separator)}>
                <div className="fr-col-12 fr-col-md-4 fr-mb-2w fr-mb-md-0">
                  <p className="fr-text--bold fr-mb-1v">{residence.name}</p>
                  {residence.city && (
                    <Tag small>{residence.departmentCode ? `${residence.city} (${residence.departmentCode})` : residence.city}</Tag>
                  )}
                </div>
                <div className="fr-col-6 fr-col-md-2">
                  <p className="fr-text--xs fr-text-mention--grey fr-mb-1v">{t('rentsLabel', { year })}</p>
                  {residence.rentsConfirmed ? (
                    <Badge severity="success" small>
                      {t('rentsConfirmed')}
                    </Badge>
                  ) : (
                    <Badge severity="error" small noIcon>
                      {t('toUpdate')}
                    </Badge>
                  )}
                </div>
                <div className="fr-col-6 fr-col-md-3">
                  <p className="fr-text--xs fr-text-mention--grey fr-mb-1v">{t('keyInfoLabel')}</p>
                  {residence.missingKeyInfo.length === 0 ? (
                    <Badge severity="success" small>
                      {t('keyInfoComplete')}
                    </Badge>
                  ) : (
                    <Badge severity="error" small noIcon>
                      {t('toUpdate')}
                    </Badge>
                  )}
                </div>
                <div className="fr-col-12 fr-col-md-3 fr-mt-2w fr-mt-md-0 fr-flex fr-justify-content-md-end">
                  <Button
                    priority="secondary"
                    size="small"
                    linkProps={{
                      href,
                      'aria-label': t(upToDate ? 'viewAriaLabel' : 'updateAriaLabel', { name: residence.name }),
                    }}
                  >
                    {upToDate ? t('view') : t('update')}
                  </Button>
                </div>
              </li>
            )
          })}
        </ul>
      </div>
    </div>
  )
}
