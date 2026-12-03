'use server'

import { headers } from 'next/headers'
import { z } from 'zod'
import { getClientIp, hashIp } from '~/server/contacts/rate-limit'
import { tryConsumeEmailSend } from '~/server/services/email-send-limit'
import { auth } from '~/services/better-auth'

export async function resendVerificationEmail(rawEmail: unknown) {
  const parsed = z.string().trim().toLowerCase().email().safeParse(rawEmail)
  if (!parsed.success) return { success: true }
  const email = parsed.data
  const requestHeaders = await headers()
  // Appelée côté serveur, l'API Better Auth échappe à son limiteur HTTP : sans ce plafond, l'action
  // permettait de bombarder n'importe quelle adresse. Réponse identique qu'un envoi ait lieu ou non.
  const allowed = await tryConsumeEmailSend('verification-resend', email, hashIp(getClientIp({ headers: requestHeaders })))
  if (!allowed) return { success: true }

  await auth.api.sendVerificationEmail({
    // Après activation, renvoyer vers la page de connexion (réassurance) plutôt que /mon-espace
    body: { email, callbackURL: '/se-connecter?activated=1' },
    headers: requestHeaders,
  })
  return { success: true }
}
