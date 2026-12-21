import { describe, expect, it } from 'vitest'
import {
  EMPTY_PLACEMENT_OWNER_ANSWER,
  getChangedPlacementAnswers,
  isPlacementAnswerFilled,
  isPlacementOwnerAnswerSufficient,
  ZPlacementSurveyAnswer,
  ZPlacementSurveyOwnerAnswer,
} from '.'

const answer = { accommodationId: 1, allocatedCount: null, mleCount: null, notTracked: false }

describe('ZPlacementSurveyAnswer', () => {
  it('accepte un nombre de logements MLE inférieur au total', () => {
    expect(ZPlacementSurveyAnswer.safeParse({ ...answer, allocatedCount: 60, mleCount: 7 }).success).toBe(true)
  })

  it('refuse plus de logements MLE que de logements attribués', () => {
    expect(ZPlacementSurveyAnswer.safeParse({ ...answer, allocatedCount: 5, mleCount: 7 }).success).toBe(false)
  })

  it('refuse une valeur sur une résidence non suivie', () => {
    expect(ZPlacementSurveyAnswer.safeParse({ ...answer, mleCount: 3, notTracked: true }).success).toBe(false)
  })
})

describe('ZPlacementSurveyOwnerAnswer', () => {
  it('refuse une part au-delà de 100 %', () => {
    expect(ZPlacementSurveyOwnerAnswer.safeParse({ ...EMPTY_PLACEMENT_OWNER_ANSWER, globalMleRate: 101 }).success).toBe(false)
  })
})

describe('complétude', () => {
  it('ne compte une résidence que si le nombre MLE est saisi ou si elle est non suivie', () => {
    expect(isPlacementAnswerFilled({ mleCount: null, notTracked: false })).toBe(false)
    expect(isPlacementAnswerFilled({ mleCount: 0, notTracked: false })).toBe(true)
    expect(isPlacementAnswerFilled({ mleCount: null, notTracked: true })).toBe(true)
  })

  it('considère l’estimation globale suffisante dès qu’un chiffre MLE ou « nous ne savons pas » est renseigné', () => {
    expect(isPlacementOwnerAnswerSufficient(EMPTY_PLACEMENT_OWNER_ANSWER)).toBe(false)
    expect(isPlacementOwnerAnswerSufficient({ ...EMPTY_PLACEMENT_OWNER_ANSWER, globalAllocatedCount: 100 })).toBe(false)
    expect(isPlacementOwnerAnswerSufficient({ ...EMPTY_PLACEMENT_OWNER_ANSWER, globalMleRate: 5 })).toBe(true)
    expect(isPlacementOwnerAnswerSufficient({ ...EMPTY_PLACEMENT_OWNER_ANSWER, sourceUnknown: true })).toBe(true)
  })
})

describe('getChangedPlacementAnswers', () => {
  it('ignore une réponse identique à la version enregistrée', () => {
    const saved = new Map([[1, { ...answer, mleCount: 2 }]])
    expect(getChangedPlacementAnswers([{ ...answer, mleCount: 2 }], saved)).toEqual([])
    expect(getChangedPlacementAnswers([{ ...answer, mleCount: 3 }], saved)).toHaveLength(1)
  })
})
