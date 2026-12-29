import { notFound, redirect } from 'next/navigation'
import { pickNextResidence } from '~/server/annual-update/next-residence'
import { getOwnerAnnualUpdateResidences, isAnnualUpdateActive, isResidenceUpToDate } from '~/server/annual-update/service'
import { getAccommodationScope } from '~/server/bailleur/accommodation-scope'
import { getBailleurContext } from '~/server/bailleur/get-bailleur-context'
import { buildHref } from '~/utils/preserve-query-params'

export const dynamic = 'force-dynamic'

type PageProps = {
  searchParams: Promise<{ ownerId?: string; apres?: string; passer?: string }>
}

export default async function AnnualUpdateNextPage({ searchParams }: PageProps) {
  if (!(await isAnnualUpdateActive())) notFound()
  const awaitedSearchParams = await searchParams
  const ctx = await getBailleurContext(awaitedSearchParams.ownerId)
  if (!ctx.hasPermission('manage_residences')) notFound()
  const scope = await getAccommodationScope(ctx.session.user.id)
  const residences = await getOwnerAnnualUpdateResidences(ctx.owner.id, scope)

  const next = pickNextResidence(
    residences.map((r) => ({ slug: r.slug, upToDate: isResidenceUpToDate(r) })),
    awaitedSearchParams.apres,
    awaitedSearchParams.passer === '1',
  )
  redirect(
    buildHref(
      next.kind === 'residence' ? `/bailleur/mise-a-jour-annuelle/residence/${next.slug}` : '/bailleur/mise-a-jour-annuelle',
      awaitedSearchParams,
    ),
  )
}
