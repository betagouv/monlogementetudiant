import { z } from 'zod'
import { ESearchOutcomeAnswer } from '~/enums/search-outcome'

export const ZSearchOutcomeAnswerValue = z.enum(ESearchOutcomeAnswer, { message: 'Veuillez choisir une des réponses proposées.' })

export const ZSearchOutcomeAnswer = z.object({
  token: z.string().min(1, { message: "Ce lien n'est plus valide." }).max(1024, { message: "Ce lien n'est plus valide." }),
  answer: ZSearchOutcomeAnswerValue,
})
export type TSearchOutcomeAnswer = z.infer<typeof ZSearchOutcomeAnswer>
