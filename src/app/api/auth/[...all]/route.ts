import * as Sentry from '@sentry/nextjs'
import { toNextJsHandler } from 'better-auth/next-js'
import { getClientIp, hashIp } from '~/server/contacts/rate-limit'
import { recordMagicLinkVerification } from '~/server/services/login-attempts'
import { clearLoginCodeFailures, isLoginCodeLocked, recordLoginCodeFailure } from '~/server/services/login-code-failures'
import { auth } from '~/services/better-auth'

const handlers = toNextJsHandler(auth)

const MAGIC_LINK_VERIFY_PATH = '/magic-link/verify'
const EMAIL_OTP_SIGN_IN_PATH = '/sign-in/email-otp'

/**
 * Une vérification réussie pose un cookie de session et redirige vers la `callbackURL`. En échec,
 * le plugin `magicLink` redirige vers l'`errorCallbackURL` (à défaut la `callbackURL`) en y ajoutant
 * `?error=…`. C'est donc la présence de ce paramètre — et non le code HTTP, qui vaut 302 dans les
 * deux cas — qui distingue les deux issues.
 */
function isVerificationSuccessful(response: Response): boolean {
  if (response.status >= 400) return false

  const location = response.headers.get('location')
  if (!location) return response.status < 300 // réponse JSON : succès sans callbackURL

  try {
    return !new URL(location, 'http://localhost').searchParams.has('error')
  } catch {
    return false
  }
}

async function readEmail(request: Request): Promise<string | null> {
  try {
    const body: unknown = await request.clone().json()
    if (body && typeof body === 'object' && 'email' in body && typeof body.email === 'string') return body.email
  } catch {
    // Corps illisible : Better Auth renverra lui-même l'erreur de validation.
  }
  return null
}

/** Codes d'erreur de Better Auth qui signifient « mauvais code » (pas un corps invalide ni une limite de débit). */
const WRONG_CODE_ERRORS = new Set(['INVALID_OTP', 'TOO_MANY_ATTEMPTS'])

async function isWrongCode(response: Response): Promise<boolean> {
  if (response.ok) return false
  try {
    const body: unknown = await response.clone().json()
    return Boolean(body && typeof body === 'object' && 'code' in body && typeof body.code === 'string' && WRONG_CODE_ERRORS.has(body.code))
  } catch {
    return false
  }
}

/**
 * Connexion par code : Better Auth limite les essais par code, mais chaque nouvel envoi remet ce
 * compteur à zéro. On compte donc aussi les mauvais codes par e-mail et par IP, sur une fenêtre
 * glissante, pour que redemander un code ne permette pas d'essayer indéfiniment. Le compteur par IP
 * empêche un tiers de verrouiller un gestionnaire en saisissant de faux codes à sa place.
 */
/** Une base indisponible ne doit pas bloquer la connexion : Better Auth plafonne déjà les essais par code. */
async function isCodeLoginLocked(email: string, ipHash: string | null): Promise<boolean> {
  try {
    return await isLoginCodeLocked(email, ipHash)
  } catch (error) {
    Sentry.captureException(error, { tags: { feature: 'login-code-failures' } })
    return false
  }
}

async function handleEmailOtpSignIn(request: Request): Promise<Response> {
  const email = await readEmail(request)
  const ipHash = hashIp(getClientIp(request))
  if (email && (await isCodeLoginLocked(email, ipHash))) {
    return Response.json(
      { code: 'LOGIN_CODE_LOCKED', message: 'Trop de codes erronés. Veuillez réessayer dans une heure.' },
      { status: 429 },
    )
  }

  const response = await handlers.POST(request)

  if (email) {
    try {
      if (response.ok) await clearLoginCodeFailures(email)
      else if (await isWrongCode(response)) await recordLoginCodeFailure(email, ipHash)
    } catch (error) {
      Sentry.captureException(error, { tags: { feature: 'login-code-failures' } })
    }
  }
  return response
}

export async function POST(request: Request): Promise<Response> {
  if (new URL(request.url).pathname.endsWith(EMAIL_OTP_SIGN_IN_PATH)) return handleEmailOtpSignIn(request)
  return handlers.POST(request)
}

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url)
  const token = url.pathname.endsWith(MAGIC_LINK_VERIFY_PATH) ? url.searchParams.get('token') : null

  const response = await handlers.GET(request)

  if (token) {
    await recordMagicLinkVerification({
      token,
      success: isVerificationSuccessful(response),
      userAgent: request.headers.get('user-agent'),
    })
  }

  return response
}
