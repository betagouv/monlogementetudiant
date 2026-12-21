import Breadcrumb from '@codegouvfr/react-dsfr/Breadcrumb'
import { getTranslations } from 'next-intl/server'
import { AnnualUpdateResidenceAlert } from '~/components/bailleur/annual-update/annual-update-residence-alert'
import { UpdateResidenceForm } from '~/components/bailleur/details/update-residence-form'
import { getResidenceAnnualUpdate, isAnnualUpdateActive, isResidenceUpToDate } from '~/server/annual-update/service'
import { getAccommodationMyById } from '~/server/bailleur/get-accommodation-my-by-id'
import { buildHref } from '~/utils/preserve-query-params'

export const dynamic = 'force-dynamic'
export const revalidate = 0

type SearchParams = { ownerId?: string }

export default async function ResidenceDetailsPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams: Promise<SearchParams>
}) {
  const [{ slug }, awaitedSearchParams] = await Promise.all([params, searchParams])
  const [t, accommodation] = await Promise.all([getTranslations('bailleur.residences'), getAccommodationMyById(slug)])
  const annualUpdate = (await isAnnualUpdateActive()) ? await getResidenceAnnualUpdate(accommodation.id) : null
  return (
    <div className="fr-container fr-pb-12w">
      <Breadcrumb
        currentPageLabel={<>{accommodation.name}</>}
        segments={[
          { label: t('breadcrumbDashboard'), linkProps: { href: buildHref('/bailleur/tableau-de-bord', awaitedSearchParams) } },
          { label: t('pageTitle'), linkProps: { href: buildHref('/bailleur/residences', awaitedSearchParams) } },
        ]}
        classes={{ root: 'fr-mt-0 fr-mb-2w fr-pt-4w' }}
      />
      <UpdateResidenceForm
        accommodation={accommodation}
        annualUpdateAlert={
          annualUpdate && !isResidenceUpToDate(annualUpdate) ? (
            <AnnualUpdateResidenceAlert rentsConfirmed={annualUpdate.rentsConfirmed} missingKeyInfo={annualUpdate.missingKeyInfo} />
          ) : null
        }
      />
    </div>
  )
}
