import { z } from 'zod'
import { frSchemaTranslator, type TSchemaTranslator } from '~/schemas/schema-translator'

const count = (t: TSchemaTranslator) =>
  z.number().int(t('errors.placementCountInvalid')).min(0, t('errors.placementCountInvalid')).nullable()

const mleWithinTotal = (a: { allocated: number | null; mle: number | null }) =>
  a.allocated === null || a.mle === null || a.mle <= a.allocated

export const createZPlacementSurveyAnswer = (t: TSchemaTranslator = frSchemaTranslator) =>
  z
    .object({
      accommodationId: z.number().int().positive(),
      allocatedCount: count(t),
      mleCount: count(t),
      notTracked: z.boolean(),
    })
    .refine((a) => !a.notTracked || (a.allocatedCount === null && a.mleCount === null), {
      message: t('errors.placementNotTrackedConflict'),
      path: ['notTracked'],
    })
    .refine((a) => mleWithinTotal({ allocated: a.allocatedCount, mle: a.mleCount }), {
      message: t('errors.placementMleExceedsTotal'),
      path: ['mleCount'],
    })

export const ZPlacementSurveyAnswer = createZPlacementSurveyAnswer()
export type TPlacementSurveyAnswer = z.infer<typeof ZPlacementSurveyAnswer>

export const createZPlacementSurveyOwnerAnswer = (t: TSchemaTranslator = frSchemaTranslator) =>
  z
    .object({
      globalAllocatedCount: count(t),
      globalMleCount: count(t),
      globalMleRate: z
        .number()
        .int(t('errors.placementRateInvalid'))
        .min(0, t('errors.placementRateInvalid'))
        .max(100, t('errors.placementRateInvalid'))
        .nullable(),
      sourceUnknown: z.boolean(),
      comment: z.string().trim().max(2000, t('errors.placementCommentTooLong')).nullable(),
    })
    .refine((o) => mleWithinTotal({ allocated: o.globalAllocatedCount, mle: o.globalMleCount }), {
      message: t('errors.placementMleExceedsTotal'),
      path: ['globalMleCount'],
    })

export const ZPlacementSurveyOwnerAnswer = createZPlacementSurveyOwnerAnswer()
export type TPlacementSurveyOwnerAnswer = z.infer<typeof ZPlacementSurveyOwnerAnswer>

export const ZPlacementSurveySaveInput = z.object({
  ownerId: z.number().int().positive().optional(),
  answers: z.array(ZPlacementSurveyAnswer).max(2000),
  owner: ZPlacementSurveyOwnerAnswer.nullable(),
})
export type TPlacementSurveySaveInput = z.infer<typeof ZPlacementSurveySaveInput>

export const EMPTY_PLACEMENT_OWNER_ANSWER: TPlacementSurveyOwnerAnswer = {
  globalAllocatedCount: null,
  globalMleCount: null,
  globalMleRate: null,
  sourceUnknown: false,
  comment: null,
}

export const isPlacementAnswerStarted = (a: Pick<TPlacementSurveyAnswer, 'allocatedCount' | 'mleCount' | 'notTracked'>): boolean =>
  a.notTracked || a.allocatedCount !== null || a.mleCount !== null

export const isPlacementAnswerFilled = (a: Pick<TPlacementSurveyAnswer, 'mleCount' | 'notTracked'>): boolean =>
  a.notTracked || a.mleCount !== null

export const isPlacementOwnerAnswerSufficient = (o: TPlacementSurveyOwnerAnswer): boolean =>
  o.sourceUnknown || o.globalMleCount !== null || o.globalMleRate !== null

const answerKey = (a: TPlacementSurveyAnswer | null): string =>
  a && isPlacementAnswerStarted(a) ? `${a.allocatedCount ?? ''}|${a.mleCount ?? ''}|${a.notTracked}` : ''

export const getChangedPlacementAnswers = (
  current: TPlacementSurveyAnswer[],
  saved: ReadonlyMap<number, TPlacementSurveyAnswer | null>,
): TPlacementSurveyAnswer[] => current.filter((a) => answerKey(a) !== answerKey(saved.get(a.accommodationId) ?? null))

const ownerKey = (o: TPlacementSurveyOwnerAnswer): string =>
  [o.globalAllocatedCount, o.globalMleCount, o.globalMleRate, o.sourceUnknown, o.comment?.trim() || ''].join('|')

export const isPlacementOwnerAnswerChanged = (current: TPlacementSurveyOwnerAnswer, saved: TPlacementSurveyOwnerAnswer): boolean =>
  ownerKey(current) !== ownerKey(saved)
