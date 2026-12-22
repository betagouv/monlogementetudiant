import { z } from 'zod'

export const ZOutcomeSurveyAnswer = z.object({
  token: z.string().min(1, { message: "Ce lien n'est plus valide." }).max(1024, { message: "Ce lien n'est plus valide." }),
  housingObtained: z.boolean({ message: 'Veuillez répondre par oui ou par non.' }),
})
export type TOutcomeSurveyAnswer = z.infer<typeof ZOutcomeSurveyAnswer>
