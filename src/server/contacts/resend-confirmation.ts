import { eq } from 'drizzle-orm'
import { contactRetentionCutoff } from '~/server/candidatures/visibility'
import { createClaimToken } from '~/server/contacts/claim-token'
import { db } from '~/server/db'
import { accommodations, contactRequests } from '~/server/db/schema'
import { env } from '~/server/env'
import { sendContactRequestConfirmationEmail } from '~/server/services/brevo'
import { tryConsumeEmailSend } from '~/server/services/email-send-limit'

/** Lien de double opt-in envoyé au visiteur : tant qu'il n'est pas cliqué, le gestionnaire ne voit rien. */
export const buildContactConfirmationUrl = (contactRequestId: string) =>
  `${env.BASE_URL}/api/contacts/confirmer?token=${encodeURIComponent(createClaimToken(contactRequestId, 'confirm'))}`

export type TResendContactConfirmationOutcome = 'sent' | 'confirmed' | 'gone'

/**
 * Renvoie le lien de confirmation d'une demande visiteur dont le lien a expiré ou n'est plus valide,
 * à l'adresse saisie dans la demande. `sent` aussi quand le plafond de renvois est atteint.
 */
export async function resendContactConfirmation(requestId: string, ipHash: string | null): Promise<TResendContactConfirmationOutcome> {
  const [request] = await db
    .select({
      id: contactRequests.id,
      email: contactRequests.email,
      userId: contactRequests.userId,
      confirmedAt: contactRequests.confirmedAt,
      createdAt: contactRequests.createdAt,
      accommodationName: accommodations.name,
    })
    .from(contactRequests)
    .innerJoin(accommodations, eq(accommodations.id, contactRequests.accommodationId))
    .where(eq(contactRequests.id, requestId))
    .limit(1)

  if (!request?.email || request.createdAt < contactRetentionCutoff()) return 'gone'
  if (request.confirmedAt || request.userId) return 'confirmed'
  if (!(await tryConsumeEmailSend('contact-confirmation-resend', request.email, ipHash))) return 'sent'

  await sendContactRequestConfirmationEmail(request.email, {
    url: buildContactConfirmationUrl(request.id),
    accommodationName: request.accommodationName,
  })
  return 'sent'
}
