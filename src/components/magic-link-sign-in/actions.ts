'use server'

import { and, eq } from 'drizzle-orm'
import { headers } from 'next/headers'
import { getClientIp, hashIp } from '~/server/contacts/rate-limit'
import { db } from '~/server/db'
import { user } from '~/server/db/schema'
import { unblockOwnerOnLogin } from '~/server/services/brevo-unblock'
import { isLoginSendRateLimited } from '~/server/services/login-attempts'
import { auth } from '~/services/better-auth'
import { safeCallbackPath } from '~/utils/safe-callback-path'

/**
 * Sans `errorCallbackURL`, un lien expiré ou déjà consommé retombe sur la `callbackURL` de succès,
 * où l'absence de session est mal interprétée : 404 muet côté gestionnaire.
 */
const ERROR_CALLBACK_URL = '/verification/erreur?role=owner'

export async function sendMagicLink(rawEmail: string, callbackURL?: string) {
  // Les comptes sont enregistrés en minuscules : une saisie « Jean@Bailleur.fr » doit les retrouver.
  const email = rawEmail.trim().toLowerCase()
  const result = await db
    .select({ id: user.id })
    .from(user)
    .where(and(eq(user.email, email), eq(user.role, 'owner')))
    .limit(1)

  if (result.length > 0) {
    const requestHeaders = await headers()
    // Plafond silencieux : la réponse ne doit pas révéler qu'un compte existe.
    if (await isLoginSendRateLimited({ email, ipHash: hashIp(getClientIp({ headers: requestHeaders })) })) {
      return { success: true }
    }
    await unblockOwnerOnLogin(email)
    await auth.api.signInMagicLink({
      body: { email, callbackURL: safeCallbackPath(callbackURL) ?? undefined, errorCallbackURL: ERROR_CALLBACK_URL },
      headers: requestHeaders,
    })
  }

  return { success: true }
}
