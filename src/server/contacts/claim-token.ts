import { createHmac, timingSafeEqual } from 'node:crypto'
import { deriveSecret } from '~/server/utils/derived-secret'
import { DAY_MS } from '~/utils/time'

/**
 * Jetons signés remis au visiteur après une demande de contact anonyme.
 *
 * Trois usages distincts, séparés par `purpose` pour qu'un jeton de préremplissage — qui circule dans
 * une URL de navigateur — ne puisse jamais servir à confirmer une demande à la place de son
 * destinataire :
 * - `claim`   : prérempli le formulaire d'inscription (`/s-inscrire?claim=…`)
 * - `confirm` : vaut double opt-in, envoyé par e-mail (`/api/contacts/confirmer?token=…`)
 * - `outcome` : ouvre l'enquête d'attribution (`/demande-de-contact/logement-obtenu?jeton=…`)
 *
 * Le rattachement effectif d'une demande à un compte ne repose sur aucun de ces jetons : il se fait
 * uniquement sur e-mail vérifié (voir `link-guest-requests.ts`).
 */
export type TClaimTokenPurpose = 'claim' | 'confirm' | 'outcome'

const TOKEN_TTL_MS: Record<TClaimTokenPurpose, number> = {
  claim: 7 * DAY_MS,
  confirm: 7 * DAY_MS,
  outcome: 30 * DAY_MS,
}

const sign = (payload: string, key: Buffer = deriveSecret('contact-claim-token')) =>
  createHmac('sha256', key).update(payload).digest('base64url')

const matches = (expected: string, received: Buffer) => {
  const expectedBuffer = Buffer.from(expected)
  return expectedBuffer.length === received.length && timingSafeEqual(expectedBuffer, received)
}

export const createClaimToken = (contactRequestId: string, purpose: TClaimTokenPurpose = 'claim'): string => {
  const payload = Buffer.from(JSON.stringify({ id: contactRequestId, purpose, exp: Date.now() + TOKEN_TTL_MS[purpose] })).toString(
    'base64url',
  )
  return `${payload}.${sign(payload)}`
}

/** Renvoie l'id de la demande si le jeton est authentique, non expiré et du bon usage, `null` sinon. */
export const verifyClaimToken = (token: string, expectedPurpose: TClaimTokenPurpose = 'claim'): string | null => {
  const [payload, signature] = token.split('.')
  if (!payload || !signature) return null

  const received = Buffer.from(signature)
  if (!matches(sign(payload), received)) return null

  try {
    const { id, purpose, exp } = JSON.parse(Buffer.from(payload, 'base64url').toString()) as {
      id?: unknown
      purpose?: unknown
      exp?: unknown
    }
    if (typeof id !== 'string' || typeof exp !== 'number' || exp < Date.now()) return null
    if (purpose !== expectedPurpose) return null
    return id
  } catch {
    return null
  }
}

/**
 * Demande désignée par un jeton, **sans en vérifier la signature ni l'expiration**. Ne sert qu'à
 * renvoyer un lien neuf à l'adresse enregistrée de la demande : rien n'est confirmé sur sa foi.
 */
export const readClaimTokenRequestId = (token: string, expectedPurpose: TClaimTokenPurpose): string | null => {
  const [payload] = token.split('.')
  if (!payload) return null
  try {
    const { id, purpose } = JSON.parse(Buffer.from(payload, 'base64url').toString()) as { id?: unknown; purpose?: unknown }
    return typeof id === 'string' && purpose === expectedPurpose ? id : null
  } catch {
    return null
  }
}
