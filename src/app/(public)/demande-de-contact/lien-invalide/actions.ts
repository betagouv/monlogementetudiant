'use server'

import { headers } from 'next/headers'
import { readClaimTokenRequestId } from '~/server/contacts/claim-token'
import { getClientIp, hashIp } from '~/server/contacts/rate-limit'
import { resendContactConfirmation, type TResendContactConfirmationOutcome } from '~/server/contacts/resend-confirmation'

export type TResendContactConfirmationState = null | { status: TResendContactConfirmationOutcome } | { status: 'error' }

export async function resendContactConfirmationLink(
  token: string,
  _previous: TResendContactConfirmationState,
): Promise<TResendContactConfirmationState> {
  const requestId = readClaimTokenRequestId(token, 'confirm')
  if (!requestId) return { status: 'gone' }
  try {
    return { status: await resendContactConfirmation(requestId, hashIp(getClientIp({ headers: await headers() }))) }
  } catch (error) {
    console.error('Renvoi du lien de confirmation de contact échoué', error)
    return { status: 'error' }
  }
}
