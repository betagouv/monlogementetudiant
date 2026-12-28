import { z } from 'zod'
import { EContactDeactivationReason } from '~/enums/contact-deactivation-reason'

export const ZContactDeactivationReasonValue = z.enum(EContactDeactivationReason, {
  message: 'Veuillez choisir une des réponses proposées.',
})

export const ZContactDeactivationReasonAnswer = z.object({
  token: z.string().min(1, { message: "Ce lien n'est plus valide." }).max(1024, { message: "Ce lien n'est plus valide." }),
  reason: ZContactDeactivationReasonValue,
})
export type TContactDeactivationReasonAnswer = z.infer<typeof ZContactDeactivationReasonAnswer>
