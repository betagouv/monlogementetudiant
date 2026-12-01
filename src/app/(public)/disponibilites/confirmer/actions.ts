'use server'

import { cookies, headers } from 'next/headers'
import { readAvailabilityConfirmTokenRecipient } from '~/server/bailleur/availability-confirm-token'
import {
  AVAILABILITY_CONFIRM_COOKIE,
  AVAILABILITY_RESEND_COOKIE,
  confirmFromEmail,
} from '~/server/bailleur/availability-email-confirmation'
import { resendAvailabilityRecap } from '~/server/bailleur/availability-recap'
import { getClientIp, hashIp } from '~/server/contacts/rate-limit'

export type TConfirmFromEmailState =
  | null
  | { status: 'success'; confirmed: number; skipped: number }
  | { status: 'failure'; reason: 'invalid' | 'expired' }
  | { status: 'error' }

export async function confirmAvailabilityFromEmail(_previous: TConfirmFromEmailState): Promise<TConfirmFromEmailState> {
  const token = (await cookies()).get(AVAILABILITY_CONFIRM_COOKIE)?.value
  try {
    const result = await confirmFromEmail(token)
    if (!result.ok) return { status: 'failure', reason: result.reason }
    return { status: 'success', confirmed: result.confirmed, skipped: result.skipped }
  } catch (error) {
    console.error('Confirmation des disponibilités depuis l’e-mail échouée', error)
    return { status: 'error' }
  }
}

export type TResendAvailabilityLinkState = null | { status: 'sent' } | { status: 'error' }

/**
 * Lien expiré ou invalide : renvoie un récap avec un lien neuf au compte que désignait ce lien, à son
 * adresse enregistrée. Même réponse qu'un e-mail parte ou non (plafond atteint, compte inconnu).
 */
export async function resendAvailabilityLink(_previous: TResendAvailabilityLinkState): Promise<TResendAvailabilityLinkState> {
  const jar = await cookies()
  const token = jar.get(AVAILABILITY_RESEND_COOKIE)?.value ?? jar.get(AVAILABILITY_CONFIRM_COOKIE)?.value
  const recipient = token ? readAvailabilityConfirmTokenRecipient(token) : null
  if (!recipient) return { status: 'sent' }
  try {
    await resendAvailabilityRecap(recipient, hashIp(getClientIp({ headers: await headers() })))
    return { status: 'sent' }
  } catch (error) {
    console.error('Renvoi du lien de confirmation des disponibilités échoué', error)
    return { status: 'error' }
  }
}
