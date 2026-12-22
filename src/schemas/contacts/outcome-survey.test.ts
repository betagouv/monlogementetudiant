import { describe, expect, it } from 'vitest'
import { ZOutcomeSurveyAnswer } from './outcome-survey'

describe('ZOutcomeSurveyAnswer', () => {
  it('accepte un jeton de taille normale', () => {
    expect(ZOutcomeSurveyAnswer.safeParse({ token: 'a'.repeat(300), housingObtained: true }).success).toBe(true)
  })

  it('refuse un jeton démesuré ou vide', () => {
    expect(ZOutcomeSurveyAnswer.safeParse({ token: 'a'.repeat(1025), housingObtained: true }).success).toBe(false)
    expect(ZOutcomeSurveyAnswer.safeParse({ token: '', housingObtained: true }).success).toBe(false)
  })
})
