import { describe, expect, it } from 'vitest'
import { ESearchOutcomeAnswer } from '~/enums/search-outcome'
import { ZSearchOutcomeAnswer } from '~/schemas/alerts/search-outcome'

describe('ZSearchOutcomeAnswer', () => {
  it('accepte les quatre réponses', () => {
    for (const answer of Object.values(ESearchOutcomeAnswer)) {
      expect(ZSearchOutcomeAnswer.safeParse({ token: 'a.b', answer }).success).toBe(true)
    }
  })

  it('refuse une réponse inconnue, un jeton vide ou démesuré', () => {
    expect(ZSearchOutcomeAnswer.safeParse({ token: 'a.b', answer: 'autre' }).success).toBe(false)
    expect(ZSearchOutcomeAnswer.safeParse({ token: '', answer: ESearchOutcomeAnswer.FOUND_VIA_MLE }).success).toBe(false)
    expect(ZSearchOutcomeAnswer.safeParse({ token: 'a'.repeat(1025), answer: ESearchOutcomeAnswer.FOUND_VIA_MLE }).success).toBe(false)
  })
})
