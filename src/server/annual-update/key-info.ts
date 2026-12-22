export const KEY_INFO_ITEMS = [
  'surfaces',
  'residenceType',
  'targetAudience',
  'accessibleApartments',
  'socialHousing',
  'scholarshipPriority',
  'photos',
] as const
export type TKeyInfoItem = (typeof KEY_INFO_ITEMS)[number]

export type KeyInfoInput = {
  residenceType: string | null
  targetAudience: string | null
  nbAccessibleApartments: number | null
  socialHousingRequired: boolean | null
  scholarshipHoldersPriority: boolean | null
  imagesUrls: string[] | null
  typologies: { superficieMin: number | null; superficieMax: number | null }[]
}

export function getMissingKeyInfo(residence: KeyInfoInput): TKeyInfoItem[] {
  const missing: TKeyInfoItem[] = []
  const surfacesFilled =
    residence.typologies.length > 0 && residence.typologies.every((t) => t.superficieMin !== null && t.superficieMax !== null)
  if (!surfacesFilled) missing.push('surfaces')
  if (!residence.residenceType?.trim()) missing.push('residenceType')
  if (!residence.targetAudience) missing.push('targetAudience')
  if (residence.nbAccessibleApartments === null) missing.push('accessibleApartments')
  if (residence.socialHousingRequired === null) missing.push('socialHousing')
  if (residence.scholarshipHoldersPriority === null) missing.push('scholarshipPriority')
  if ((residence.imagesUrls?.length ?? 0) === 0) missing.push('photos')
  return missing
}
