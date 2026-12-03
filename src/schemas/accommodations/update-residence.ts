import { z } from 'zod'
import { EResidenceType } from '~/enums/residence-type'
import { ETargetAudience } from '~/enums/target-audience'
import { frSchemaTranslator, type TSchemaTranslator } from '~/schemas/schema-translator'
import { FRENCH_PHONE_NUMBER_REGEX, normalizeFrenchPhoneNumber } from '~/utils/phone-number'
import { isValidVirtualTourInput } from '~/utils/virtual-tour'
import { createZTypologies, type TTypologyOptions } from './typology'

export const DESCRIPTION_SECTION_KEYS = [
  'locationAndProximity',
  'servicesAndEquipment',
  'receptionAndContact',
  'practicalInfo',
  'otherInformation',
] as const

export type TDescriptionSectionKey = (typeof DESCRIPTION_SECTION_KEYS)[number]

export const createZUpdateResidence = (t: TSchemaTranslator = frSchemaTranslator, options: TTypologyOptions = {}) =>
  z.object({
    name: z.string().min(1, t('errors.residenceNameRequired')).optional(),
    residenceType: z.enum(EResidenceType, { error: t('errors.residenceTypeRequired') }).optional(),
    targetAudience: z.enum(ETargetAudience, { error: t('errors.targetAudienceRequired') }).optional(),
    addresses: z
      .array(
        z.object({
          address: z.string().min(1, t('errors.addressRequired')),
          city: z.string().min(1, t('errors.cityRequired')),
          postalCode: z.string().min(1, t('errors.postalCodeRequired')),
        }),
      )
      .min(1, t('errors.addressesRequired'))
      .optional(),
    description: z.string().optional(),
    tagline: z.string().optional(),
    locationAndProximity: z.string().optional(),
    servicesAndEquipment: z.string().optional(),
    receptionAndContact: z.string().optional(),
    practicalInfo: z.string().optional(),
    otherInformation: z.string().optional(),
    rentalChargesDetails: z.string().optional(),
    externalUrl: z
      .url({ protocol: /^https?$/, error: t('errors.urlInvalid') })
      .optional()
      .or(z.literal('')),
    virtualTourUrl: z.string().max(2000).refine(isValidVirtualTourInput, t('errors.virtualTourNotAllowed')).optional(),
    phoneNumber: z
      .string()
      .transform(normalizeFrenchPhoneNumber)
      .pipe(z.string().min(1, t('errors.phoneNumberRequired')).regex(FRENCH_PHONE_NUMBER_REGEX, t('errors.phoneNumberInvalid')))
      .nullish(),

    acceptWaitingList: z.boolean().optional(),

    // Typologies as a structured array (validations live in ZTypology / ZTypologies).
    typologies: createZTypologies(t, options).optional(),

    nbAccessibleApartments: z
      .number()
      .int(t('errors.nbAccessibleApartmentsPositive'))
      .min(0, t('errors.nbAccessibleApartmentsPositive'))
      .nullish(),
    nbColivingApartments: z
      .number()
      .int(t('errors.nbColivingApartmentsPositive'))
      .min(0, t('errors.nbColivingApartmentsPositive'))
      .nullish(),

    refrigerator: z.boolean().optional(),
    laundryRoom: z.boolean().optional(),
    bathroom: z.enum(['private', 'shared']).optional(),
    kitchenType: z.enum(['private', 'shared']).optional(),
    microwave: z.boolean().optional(),
    secureAccess: z.boolean().optional(),
    parking: z.boolean().optional(),
    commonAreas: z.boolean().optional(),
    bikeStorage: z.boolean().optional(),
    desk: z.boolean().optional(),
    residenceManager: z.boolean().optional(),
    cookingPlates: z.boolean().optional(),
    wifi: z.boolean().optional(),
    imagesUrls: z.array(z.string().transform((url) => encodeURI(url))).optional(),

    published: z.boolean().optional(),
    scholarshipHoldersPriority: z.boolean().optional(),
    socialHousingRequired: z.boolean().optional(),
  })

export const ZUpdateResidence = createZUpdateResidence()

/** Fiche résidence (formulaire et mutation) : disponibilité obligatoire dès que le total est renseigné. */
export const createZUpdateResidenceForm = (t: TSchemaTranslator = frSchemaTranslator) =>
  createZUpdateResidence(t, { requireAvailabilityWithTotal: true })

export const ZUpdateResidenceForm = createZUpdateResidenceForm()

export type TUpdateResidence = z.infer<typeof ZUpdateResidence>
