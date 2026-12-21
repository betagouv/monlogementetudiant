import { getTranslations } from 'next-intl/server'

type TAvailabilityTitleInput = {
  isCrous: boolean
  nbAvailable: number | null
  nbTotalApartments: number | null
}

export const getAvailabilityTitle = async ({ isCrous, nbAvailable, nbTotalApartments }: TAvailabilityTitleInput) => {
  const t = await getTranslations('accomodation')
  if (isCrous && nbTotalApartments) return t('sidebar.totalCount', { count: nbTotalApartments })
  if (nbAvailable === null) return t('unknownAvailability')
  if (nbAvailable === 0) return t('sidebar.noneAvailable')
  return t('sidebar.availableCount', { count: nbAvailable })
}
