import Breadcrumb from '@codegouvfr/react-dsfr/Breadcrumb'
import { notFound } from 'next/navigation'
import { getTranslations } from 'next-intl/server'
import { AnnualUpdateLeaveGuard } from '~/components/bailleur/annual-update/annual-update-leave-guard'
import { AnnualUpdateProgress } from '~/components/bailleur/annual-update/annual-update-progress'
import { AnnualUpdateResidenceAlert } from '~/components/bailleur/annual-update/annual-update-residence-alert'
import { UpdateResidenceForm } from '~/components/bailleur/details/update-residence-form'
import {
  ANNUAL_UPDATE_YEAR,
  getOwnerAnnualUpdateResidences,
  isAnnualUpdateActive,
  isResidenceUpToDate,
  summarizeAnnualUpdate,
} from '~/server/annual-update/service'
import { getAccommodationScope } from '~/server/bailleur/accommodation-scope'
import { getAccommodationMyById } from '~/server/bailleur/get-accommodation-my-by-id'
import { getBailleurContext } from '~/server/bailleur/get-bailleur-context'
import { buildHref } from '~/utils/preserve-query-params'
import styles from '../../mise-a-jour-annuelle.module.css'

export const dynamic = 'force-dynamic'

const LIST_PATH = '/bailleur/mise-a-jour-annuelle'
const NEXT_PATH = '/bailleur/mise-a-jour-annuelle/suivante'

type PageProps = {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ ownerId?: string }>
}

export default async function AnnualUpdateResidencePage({ params, searchParams }: PageProps) {
  if (!(await isAnnualUpdateActive())) notFound()
  const [{ slug }, awaitedSearchParams] = await Promise.all([params, searchParams])
  const ctx = await getBailleurContext(awaitedSearchParams.ownerId)
  if (!ctx.hasPermission('manage_residences')) notFound()
  const [t, residences] = await Promise.all([
    getTranslations('bailleur.annualUpdate'),
    getAccommodationScope(ctx.session.user.id).then((scope) => getOwnerAnnualUpdateResidences(ctx.owner.id, scope)),
  ])
  const current = residences.find((r) => r.slug === slug)
  if (!current) notFound()
  const accommodation = await getAccommodationMyById(slug)

  const summary = summarizeAnnualUpdate(residences)
  const remaining = summary.total - summary.upToDate
  const othersRemaining = remaining - (isResidenceUpToDate(current) ? 0 : 1)
  const year = ANNUAL_UPDATE_YEAR

  return (
    <div className="fr-container fr-pb-12w">
      <Breadcrumb
        currentPageLabel={<>{accommodation.name}</>}
        segments={[
          { label: t('breadcrumbDashboard'), linkProps: { href: buildHref('/bailleur/tableau-de-bord', awaitedSearchParams) } },
          { label: t('breadcrumbCurrent', { year }), linkProps: { href: buildHref(LIST_PATH, awaitedSearchParams) } },
        ]}
        classes={{ root: 'fr-mt-0 fr-mb-2w fr-pt-4w' }}
      />
      <div className={`fr-p-3w fr-mb-4w ${styles.card}`}>
        <p className="fr-text--bold fr-mb-2w">{t('tunnel.title', { year })}</p>
        <AnnualUpdateProgress upToDate={summary.upToDate} total={summary.total} />
        <div className="fr-flex fr-flex-wrap fr-flex-gap-4v fr-justify-content-space-between fr-mt-2w">
          <a className="fr-link fr-icon-arrow-left-line fr-link--icon-left" href={buildHref(LIST_PATH, awaitedSearchParams)}>
            {t('tunnel.backToList')}
          </a>
          {othersRemaining > 0 && (
            <a
              className="fr-link fr-icon-arrow-right-line fr-link--icon-right"
              href={buildHref(NEXT_PATH, awaitedSearchParams, { apres: slug, passer: 1 })}
            >
              {t('tunnel.skip')}
            </a>
          )}
        </div>
      </div>
      <UpdateResidenceForm
        accommodation={accommodation}
        annualUpdateAlert={
          isResidenceUpToDate(current) ? null : (
            <AnnualUpdateResidenceAlert rentsConfirmed={current.rentsConfirmed} missingKeyInfo={current.missingKeyInfo} />
          )
        }
        saveLabel={t(othersRemaining > 0 ? 'tunnel.saveAndNext' : 'tunnel.saveAndFinish')}
        afterSaveHref={buildHref(NEXT_PATH, awaitedSearchParams, { apres: slug })}
      />
      {remaining > 0 && <AnnualUpdateLeaveGuard remaining={remaining} />}
    </div>
  )
}
