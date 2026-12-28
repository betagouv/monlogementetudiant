import { z } from 'zod'
import { EReminderType, REASON_TAGS, REMINDER_TAGS } from '~/enums/reminder-email'
import type { TContactDeactivationReasonUrls } from '~/server/bailleur/contact-deactivation-reason'
import type { InactivityReason } from '~/server/bailleur/inactivity-rules'
import { env } from '~/server/env'
import type { TSearchOutcomeUrls } from '~/server/student/search-outcome'
import { formatLongDay } from '~/utils/formatDate'
import { maskEmail } from '~/utils/mask-email'
import { redirectEmail } from '~/utils/redirect-email'

const SENDER_EMAIL = 'no-reply@monlogementetudiant.beta.gouv.fr'

// Seule la production explicite envoie aux vraies adresses : partout ailleurs (staging, dev, env
// absent), le destinataire est réécrit vers le Mailpit de la QA.
const recipient = (email: string) => ({
  email: env.NEXT_PUBLIC_APP_ENV === 'production' ? email : redirectEmail(email, env.BREVO_REDIRECT_DOMAIN),
})

const brevoHeaders = {
  'api-key': env.BREVO_API_KEY,
  'Content-Type': 'application/json',
  Accept: 'application/json',
}

// --- Brevo Emails ---

interface TemplateEmailParams {
  to: string
  templateId: number
  // Brevo accepte des valeurs imbriquées dans `params` (ex. liste d'objets parcourue
  // par un `{% for %}` dans le template).
  params?: Record<string, string | boolean | string[] | Array<Record<string, string | number | boolean>>>
}

const ZBrevoSendResponse = z.object({ messageId: z.string() })

/**
 * Sans délai, un Brevo lent garde la requête ouverte jusqu'au timeout par défaut de Node (~300 s) :
 * c'est le cas de `contacts.create`, publique, qui envoie l'e-mail de confirmation en ligne.
 */
const BREVO_TIMEOUT_MS = 15_000

/**
 * Brevo a répondu et refusé l'envoi : rien n'est parti. À distinguer d'un délai dépassé ou d'une
 * coupure réseau, après lesquels l'e-mail a pu partir sans que la réponse nous parvienne.
 */
export class BrevoRejectedError extends Error {}

/** Échecs survenus avant que la requête n'atteigne Brevo : rien n'est parti, on peut relancer. */
const NOT_SENT_ERROR_CODES = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH', 'EHOSTUNREACH', 'UND_ERR_CONNECT_TIMEOUT'])

export const isNotSentError = (error: unknown): boolean => {
  const cause = error instanceof Error ? error.cause : undefined
  const code = cause && typeof cause === 'object' && 'code' in cause ? cause.code : undefined
  return typeof code === 'string' && NOT_SENT_ERROR_CODES.has(code)
}

const reminderTags = (type: EReminderType, reasons: InactivityReason[] = []) => [
  ...new Set([REMINDER_TAGS[type], ...reasons.map((reason) => REASON_TAGS[reason])]),
]

export async function sendTemplateEmail({
  to,
  templateId,
  params,
  tags,
}: TemplateEmailParams & { tags?: string[] }): Promise<string | null> {
  const response = await fetch(env.BREVO_API_URL, {
    method: 'POST',
    headers: brevoHeaders,
    signal: AbortSignal.timeout(BREVO_TIMEOUT_MS),
    body: JSON.stringify({
      to: [recipient(to)],
      templateId,
      replyTo: { email: SENDER_EMAIL },
      ...(params && { params }),
      ...(tags?.length && { tags }),
    }),
  })

  if (!response.ok) {
    const error = await response.text()
    throw new Error(`Brevo email failed: ${response.status} ${error}`)
  }

  const result = ZBrevoSendResponse.safeParse(await response.json().catch(() => null))
  if (!result.success) {
    console.warn(`Réponse Brevo sans messageId pour ${maskEmail(to)} (template ${templateId})`)
    return null
  }
  return result.data.messageId
}

interface RawEmailParams {
  to: string[]
  subject: string
  textContent: string
  senderName?: string
  /** Coupe l'appel au-delà du délai : un Brevo bloqué ne doit pas faire traîner un conteneur cron. */
  timeoutMs?: number
}

/**
 * Envoi en texte libre (sans template Brevo), réservé aux mails internes d'exploitation dont
 * le contenu est trop variable pour un template (message d'erreur, stack). Contrairement aux
 * envois par template, l'expéditeur doit être fourni explicitement.
 *
 * Pas de redirection hors production : les destinataires sont des adresses internes
 * (`CRON_FAILURE_EMAILS`) réglées par environnement, et l'équipe doit recevoir les alertes du staging.
 */
export async function sendRawEmail({
  to,
  subject,
  textContent,
  senderName = 'MLE Crons',
  timeoutMs = 10_000,
}: RawEmailParams): Promise<void> {
  const response = await fetch(env.BREVO_API_URL, {
    method: 'POST',
    headers: brevoHeaders,
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({
      sender: { email: SENDER_EMAIL, name: senderName },
      to: to.map((email) => ({ email })),
      replyTo: { email: SENDER_EMAIL },
      subject,
      textContent,
    }),
  })

  if (!response.ok) {
    const error = await response.text()
    throw new Error(`Brevo raw email failed: ${response.status} ${error}`)
  }
}

export async function sendVerificationEmail(email: string, url: string): Promise<void> {
  await sendTemplateEmail({
    to: email,
    templateId: env.BREVO_TEMPLATE_VALIDATION,
    params: { VALIDATION_LINK: url },
  })
}

export async function sendStudentWelcomeEmail(email: string): Promise<void> {
  await sendTemplateEmail({
    to: email,
    templateId: env.BREVO_TEMPLATE_STUDENT_WELCOME,
  })
}

export async function sendResetPasswordEmail(email: string, url: string): Promise<void> {
  await sendTemplateEmail({
    to: email,
    templateId: env.BREVO_TEMPLATE_RESET_PASSWORD,
    params: { RESET_LINK: url },
  })
}

export async function sendMagicLinkEmail(email: string, url: string, otp?: string): Promise<void> {
  await sendTemplateEmail({
    to: email,
    templateId: env.BREVO_TEMPLATE_MAGIC_LINK,
    params: otp ? { MAGIC_LINK: url, OTP_CODE: otp } : { MAGIC_LINK: url },
  })
}

/**
 * Double opt-in d'une demande de contact laissée en visiteur : tant que ce lien n'est pas cliqué,
 * les coordonnées ne sont pas transmises au gestionnaire.
 */
export async function sendContactRequestConfirmationEmail(
  email: string,
  params: { url: string; accommodationName: string },
): Promise<void> {
  await sendTemplateEmail({
    to: email,
    templateId: env.BREVO_TEMPLATE_CONTACT_CONFIRMATION,
    params: { CONFIRMATION_LINK: params.url, ACCOMMODATION_NAME: params.accommodationName },
  })
}

export async function sendApplicationsManagementGrantedEmail(
  email: string,
  params: { firstname: string; ownerName: string; residences: string[]; residencesCount: number; url: string },
): Promise<void> {
  await sendTemplateEmail({
    to: email,
    templateId: env.BREVO_TEMPLATE_APPLICATIONS_MANAGEMENT_GRANTED,
    params: {
      FIRSTNAME: params.firstname,
      OWNER_NAME: params.ownerName,
      RESIDENCES: params.residences,
      RESIDENCES_COUNT: String(params.residencesCount),
      LINK: params.url,
    },
  })
}

export async function sendApplicationsSuspendedEmail(
  email: string,
  params: { firstname: string; residenceName: string; suspendedBy: string; ownerName: string; suspendedAt: string; url: string },
): Promise<void> {
  await sendTemplateEmail({
    to: email,
    templateId: env.BREVO_TEMPLATE_APPLICATIONS_SUSPENDED,
    params: {
      FIRSTNAME: params.firstname,
      RESIDENCE_NAME: params.residenceName,
      SUSPENDED_BY: params.suspendedBy,
      OWNER_NAME: params.ownerName,
      SUSPENDED_AT: params.suspendedAt,
      LINK: params.url,
    },
  })
}

export async function sendContactRequestNotRetainedEmail(
  email: string,
  params: { residenceName: string; cityName: string; ownerName: string; searchUrl: string; alertUrl: string },
  { force = false }: { force?: boolean } = {},
): Promise<void> {
  // Email adressé à un étudiant : jamais d'envoi depuis un environnement de dev/recette,
  // dont les bases contiennent de vraies adresses.
  if (env.NEXT_PUBLIC_APP_ENV !== 'production' && !force) {
    console.info(`[${env.NEXT_PUBLIC_APP_ENV}] email « demande non retenue » non envoyé à ${maskEmail(email)}`)
    return
  }

  await sendTemplateEmail({
    to: email,
    templateId: env.BREVO_TEMPLATE_CONTACT_NOT_RETAINED,
    params: {
      RESIDENCE_NAME: params.residenceName,
      VILLE_NAME: params.cityName,
      OWNER_NAME: params.ownerName,
      SEARCH_LINK: params.searchUrl,
      ALERT_LINK: params.alertUrl,
    },
  })
}

export async function sendContactOutcomeSurveyEmail(
  email: string,
  params: { residenceName: string; cityName: string; ownerName: string; url: string },
  { force = false }: { force?: boolean } = {},
): Promise<void> {
  if (env.NEXT_PUBLIC_APP_ENV !== 'production' && !force) {
    console.info(`[${env.NEXT_PUBLIC_APP_ENV}] enquête d'attribution non envoyée à ${maskEmail(email)}`)
    return
  }

  await sendTemplateEmail({
    to: email,
    templateId: env.BREVO_TEMPLATE_CONTACT_OUTCOME_SURVEY,
    params: {
      RESIDENCE_NAME: params.residenceName,
      VILLE_NAME: params.cityName,
      OWNER_NAME: params.ownerName,
      LINK: params.url,
    },
  })
}

export async function sendContactModeActivatedEmail(email: string, params: { ownerName: string }): Promise<void> {
  await sendTemplateEmail({
    to: email,
    templateId: env.BREVO_TEMPLATE_CONTACT_MODE_ACTIVATED,
    params: { OWNER_NAME: params.ownerName },
  })
}

export async function sendContactModeDeactivatedEmail(
  email: string,
  params: { ownerName: string } & TContactDeactivationReasonUrls,
): Promise<void> {
  await sendTemplateEmail({
    to: email,
    templateId: env.BREVO_TEMPLATE_CONTACT_MODE_DEACTIVATED,
    params: {
      OWNER_NAME: params.ownerName,
      NO_AVAILABILITY_URL: params.noAvailabilityUrl,
      TOO_MANY_REQUESTS_URL: params.tooManyRequestsUrl,
      OTHER_CHANNEL_URL: params.otherChannelUrl,
    },
  })
}

export async function sendContactResidencesUpdatedEmail(
  email: string,
  params: { ownerName: string; deactivatedResidences: string[]; activatedResidences: string[]; activeCount: number },
): Promise<void> {
  await sendTemplateEmail({
    to: email,
    templateId: env.BREVO_TEMPLATE_CONTACT_RESIDENCES_UPDATED,
    params: {
      OWNER_NAME: params.ownerName,
      DEACTIVATED_RESIDENCES: params.deactivatedResidences,
      ACTIVATED_RESIDENCES: params.activatedResidences,
      ACTIVE_COUNT: String(params.activeCount),
    },
  })
}

export async function sendContactDailyDigestEmail(
  email: string,
  params: { date: string; residences: Array<{ name: string; count: number }>; totalCount: number },
  { force = false }: { force?: boolean } = {},
): Promise<void> {
  if (env.NEXT_PUBLIC_APP_ENV !== 'production' && !force) {
    console.info(`[${env.NEXT_PUBLIC_APP_ENV}] récapitulatif quotidien des demandes non envoyé à ${maskEmail(email)}`)
    return
  }

  await sendTemplateEmail({
    to: email,
    templateId: env.BREVO_TEMPLATE_CONTACT_DAILY_DIGEST,
    params: {
      DATE: params.date,
      RESIDENCES: params.residences,
      TOTAL_COUNT: String(params.totalCount),
    },
  })
}

export async function sendStudentGoalReminderEmail(
  email: string,
  params: { goalTitle: string },
  { force = false }: { force?: boolean } = {},
): Promise<void> {
  if (env.NEXT_PUBLIC_APP_ENV !== 'production' && !force) {
    console.info(`[${env.NEXT_PUBLIC_APP_ENV}] rappel d'objectif non envoyé à ${maskEmail(email)}`)
    return
  }

  await sendTemplateEmail({
    to: email,
    templateId: env.BREVO_TEMPLATE_STUDENT_GOAL_REMINDER,
    params: { objectif: params.goalTitle },
  })
}

type InactivityEmailParams = { firstname: string; ownerName: string; residences: string[]; url: string }

const inactivityParams = (params: InactivityEmailParams) => ({
  FIRSTNAME: params.firstname,
  OWNER_NAME: params.ownerName,
  RESIDENCES: params.residences,
  RESIDENCES_COUNT: String(params.residences.length),
  LINK: params.url,
})

export async function sendApplicationsInactivityWarningEmail(
  email: string,
  params: InactivityEmailParams,
  { force = false, reasons }: { force?: boolean; reasons?: InactivityReason[] } = {},
): Promise<string | null> {
  if (env.NEXT_PUBLIC_APP_ENV !== 'production' && !force) {
    console.info(`[${env.NEXT_PUBLIC_APP_ENV}] alerte d'inactivité non envoyée à ${maskEmail(email)}`)
    return null
  }

  return sendTemplateEmail({
    to: email,
    templateId: env.BREVO_TEMPLATE_APPLICATIONS_INACTIVITY_WARNING,
    params: inactivityParams(params),
    tags: reminderTags(EReminderType.APPLICATIONS_INACTIVITY_WARNING, reasons),
  })
}

type InactivityEmailOptions = { force?: boolean; reasons?: InactivityReason[] }

async function sendAutoSuspendedEmail(
  templateId: number,
  email: string,
  params: InactivityEmailParams,
  { force = false, reasons }: InactivityEmailOptions,
): Promise<string | null> {
  if (env.NEXT_PUBLIC_APP_ENV !== 'production' && !force) {
    console.info(`[${env.NEXT_PUBLIC_APP_ENV}] suspension automatique non envoyée à ${maskEmail(email)}`)
    return null
  }

  return sendTemplateEmail({
    to: email,
    templateId,
    params: inactivityParams(params),
    tags: reminderTags(EReminderType.APPLICATIONS_AUTO_SUSPENDED, reasons),
  })
}

export const sendApplicationsAutoSuspendedEmail = (email: string, params: InactivityEmailParams, options: InactivityEmailOptions = {}) =>
  sendAutoSuspendedEmail(env.BREVO_TEMPLATE_APPLICATIONS_AUTO_SUSPENDED, email, params, options)

export const sendApplicationsStaleAvailabilitySuspendedEmail = (
  email: string,
  params: InactivityEmailParams,
  options: InactivityEmailOptions = {},
) => sendAutoSuspendedEmail(env.BREVO_TEMPLATE_APPLICATIONS_STALE_AVAILABILITY_SUSPENDED, email, params, options)

export type AvailabilityRecapResidence = {
  name: string
  city: string | null
  nbAvailable: number
  lastUpdatedAt: Date | null
  /** Aucune typologie renseignée. */
  unset: boolean
  /** Au moins une typologie non renseignée : « Rien n'a changé » la passera à zéro. */
  incomplete: boolean
}

export type AvailabilityRecapEmailParams = {
  firstname: string
  ownerName: string
  residences: AvailabilityRecapResidence[]
  confirmUrl: string
  updateUrl: string
  deadline?: Date
}

const availabilityLabel = (count: number) => {
  if (count === 0) return 'Aucune disponibilité'
  return count === 1 ? '1 disponibilité' : `${count} disponibilités`
}

export const availabilityRecapParams = (params: AvailabilityRecapEmailParams) => {
  const nothingFilled = params.residences.length > 0 && params.residences.every((residence) => residence.unset)
  return {
    FIRSTNAME: params.firstname,
    OWNER_NAME: params.ownerName,
    RESIDENCES: params.residences.map((residence) => ({
      NAME: residence.name,
      CITY: residence.city ?? '',
      AVAILABLE: residence.nbAvailable,
      AVAILABLE_LABEL: residence.unset ? 'Non communiquée' : availabilityLabel(residence.nbAvailable),
      UPDATED_AT: residence.lastUpdatedAt ? formatLongDay(residence.lastUpdatedAt) : 'non renseignée',
      UNSET: residence.unset,
    })),
    CONFIRM_HIDDEN: nothingFilled,
    HAS_UNSET: !nothingFilled && params.residences.some((residence) => residence.incomplete),
    RESIDENCES_COUNT: String(params.residences.length),
    CONFIRM_LINK: params.confirmUrl,
    UPDATE_LINK: params.updateUrl,
    DEADLINE: params.deadline ? formatLongDay(params.deadline) : '',
  }
}

export type SendAvailabilityRecapEmail = (
  email: string,
  params: AvailabilityRecapEmailParams,
  options?: { force?: boolean },
) => Promise<string | null>

export const sendAvailabilityResetWarningEmail: SendAvailabilityRecapEmail = async (email, params, { force = false } = {}) => {
  if (env.NEXT_PUBLIC_APP_ENV !== 'production' && !force) {
    console.info(`[${env.NEXT_PUBLIC_APP_ENV}] alerte de disponibilités périmées non envoyée à ${maskEmail(email)}`)
    return null
  }

  return sendTemplateEmail({
    to: email,
    templateId: env.BREVO_TEMPLATE_AVAILABILITY_RESET_WARNING,
    params: availabilityRecapParams(params),
    tags: reminderTags(EReminderType.AVAILABILITY_RESET_WARNING),
  })
}

export const sendAvailabilityMonthlyRecapEmail: SendAvailabilityRecapEmail = async (email, params, { force = false } = {}) => {
  if (env.NEXT_PUBLIC_APP_ENV !== 'production' && !force) {
    console.info(`[${env.NEXT_PUBLIC_APP_ENV}] récap mensuel des disponibilités non envoyé à ${maskEmail(email)}`)
    return null
  }

  return sendTemplateEmail({
    to: email,
    templateId: env.BREVO_TEMPLATE_AVAILABILITY_MONTHLY_RECAP,
    params: availabilityRecapParams(params),
    tags: reminderTags(EReminderType.AVAILABILITY_MONTHLY_RECAP),
  })
}

export type AvailabilityResetDoneEmailParams = {
  firstname: string
  ownerName: string
  residences: { name: string; city: string | null }[]
  updateUrl: string
}

export async function sendAvailabilityResetDoneEmail(
  email: string,
  params: AvailabilityResetDoneEmailParams,
  { force = false }: { force?: boolean } = {},
): Promise<string | null> {
  if (env.NEXT_PUBLIC_APP_ENV !== 'production' && !force) {
    console.info(`[${env.NEXT_PUBLIC_APP_ENV}] avis de disponibilités effacées non envoyé à ${maskEmail(email)}`)
    return null
  }

  return sendTemplateEmail({
    to: email,
    templateId: env.BREVO_TEMPLATE_AVAILABILITY_RESET_DONE,
    tags: reminderTags(EReminderType.AVAILABILITY_RESET_DONE),
    params: {
      FIRSTNAME: params.firstname,
      OWNER_NAME: params.ownerName,
      RESIDENCES: params.residences.map((residence) => ({ NAME: residence.name, CITY: residence.city ?? '' })),
      RESIDENCES_COUNT: String(params.residences.length),
      UPDATE_LINK: params.updateUrl,
    },
  })
}

export async function sendOwnerAccountActivated(email: string, url: string): Promise<void> {
  await sendTemplateEmail({
    to: email,
    templateId: env.BREVO_TEMPLATE_MAGIC_LINK,
    params: { MAGIC_LINK: url },
  })
}

export async function sendOwnerWelcomeEmail(
  email: string,
  { firstname, lastname, isAdministrator }: { firstname: string; lastname: string; isAdministrator: boolean },
): Promise<void> {
  await sendTemplateEmail({
    to: email,
    templateId: env.BREVO_TEMPLATE_OWNER_WELCOME,
  })
  await syncBrevoOwnerCreated(email, { firstname, lastname, isAdministrator })
}

export async function sendAdminResetPasswordEmail(email: string): Promise<void> {
  await sendTemplateEmail({
    to: email,
    templateId: env.BREVO_TEMPLATE_ADMIN_RESET_PASSWORD,
  })
}

export async function sendAlertCreationConfirmationEmail(
  email: string,
  params: {
    alertName: string
    city?: string
    academy?: string
    maxBudget: number
  },
): Promise<void> {
  try {
    const UNDEFINED = 'Non définie'
    await sendTemplateEmail({
      to: email,
      templateId: env.BREVO_TEMPLATE_ALERT_CREATION,
      params: {
        alertName: params.alertName,
        maxBudget: String(params.maxBudget),
        city: params.city ?? UNDEFINED,
        academy: params.academy ?? UNDEFINED,
      },
    })
  } catch (error) {
    console.error('sendAlertCreationConfirmationEmail failed:', error)
  }
}

type TAlertExpirationEmailParams = { alertName: string; alertsUrl: string } & TSearchOutcomeUrls

export async function sendAlertExpiryReminderEmail(
  email: string,
  params: TAlertExpirationEmailParams,
  { force = false }: { force?: boolean } = {},
): Promise<void> {
  if (env.NEXT_PUBLIC_APP_ENV !== 'production' && !force) {
    console.info(`[${env.NEXT_PUBLIC_APP_ENV}] relance de péremption non envoyée à ${maskEmail(email)}`)
    return
  }

  await sendTemplateEmail({
    to: email,
    templateId: env.BREVO_TEMPLATE_ALERT_EXPIRY_REMINDER,
    params,
  })
}

export async function sendAlertDeactivationEmail(
  email: string,
  params: TAlertExpirationEmailParams,
  { force = false }: { force?: boolean } = {},
): Promise<void> {
  if (env.NEXT_PUBLIC_APP_ENV !== 'production' && !force) {
    console.info(`[${env.NEXT_PUBLIC_APP_ENV}] désactivation d'alerte non envoyée à ${maskEmail(email)}`)
    return
  }

  await sendTemplateEmail({
    to: email,
    templateId: env.BREVO_TEMPLATE_ALERT_DEACTIVATION,
    params,
  })
}

export async function sendStudentAlertEmail(
  email: string,
  params: {
    firstName: string
    alertName?: string
    accommodations: { nom: string; url: string }[]
    suggestions?: { nom: string; url: string }[]
  },
): Promise<void> {
  // On n'envoie réellement les alertes qu'en production, jamais en dev ni en staging.
  if (env.NEXT_PUBLIC_APP_ENV !== 'production') {
    console.info(`[${env.NEXT_PUBLIC_APP_ENV}] email d'alerte non envoyé à ${maskEmail(email)}`)
    return
  }

  // Une liste vide doit disparaître du payload : le template masque la section
  // « Suggestions » sur l'absence du paramètre.
  const { suggestions, ...rest } = params
  const templateParams = suggestions && suggestions.length > 0 ? { ...rest, suggestions } : rest

  let response: Response
  try {
    response = await fetch(env.BREVO_API_URL, {
      method: 'POST',
      headers: brevoHeaders,
      signal: AbortSignal.timeout(BREVO_TIMEOUT_MS),
      body: JSON.stringify({
        to: [recipient(email)],
        templateId: env.BREVO_TEMPLATE_STUDENT_ALERT,
        replyTo: { email: SENDER_EMAIL },
        params: templateParams,
      }),
    })
  } catch (error) {
    if (isNotSentError(error))
      throw new BrevoRejectedError(`Brevo student alert email not sent: ${(error as Error).message}`, { cause: error })
    throw error
  }

  if (!response.ok) {
    const error = await response.text()
    throw new BrevoRejectedError(`Brevo student alert email failed: ${response.status} ${error}`)
  }
}

// --- Brevo Contacts ---
type BrevoEspaceGestionnaire = {
  COMPTE_ESPACE_GESTIONNAIRE: boolean
  // Date 'YYYY-MM-DD' pour les gestionnaires, chaîne vide pour vider l'attribut (étudiants)
  DATE_CREATION_COMPTE_ESPACE_GESTIONNAIRE: string
  ADMIN: boolean
  NOM: string
  PRENOM: string
}
type BrevoDataUpdated = {
  DATE_DERNIERE_MAJ_DONNEES: string
}
type BrevoAdministrator = {
  ADMIN: boolean
}

async function updateBrevoContactAttributes(
  email: string,
  attributes: BrevoDataUpdated | BrevoEspaceGestionnaire | BrevoAdministrator,
): Promise<void> {
  const response = await fetch(env.BREVO_CONTACTS_API_URL, {
    method: 'POST',
    headers: brevoHeaders,
    signal: AbortSignal.timeout(BREVO_TIMEOUT_MS),
    body: JSON.stringify({
      email,
      attributes,
      updateEnabled: true,
    }),
  })

  if (!response.ok) {
    const error = await response.text()
    throw new Error(`Échec de la mise à jour du contact Brevo : ${response.status} ${error}`)
  }
}

export async function syncBrevoOwnerCreated(
  email: string,
  { firstname, lastname, createdAt, isAdministrator }: { firstname: string; lastname: string; createdAt?: Date; isAdministrator: boolean },
): Promise<void> {
  await updateBrevoContactAttributes(email, {
    COMPTE_ESPACE_GESTIONNAIRE: true,
    DATE_CREATION_COMPTE_ESPACE_GESTIONNAIRE: (createdAt ?? new Date()).toISOString().split('T')[0],
    ADMIN: isAdministrator,
    NOM: lastname,
    PRENOM: firstname,
  })
}

export async function syncBrevoStudentCreated(
  email: string,
  { firstname, lastname }: { firstname: string; lastname: string },
): Promise<void> {
  await updateBrevoContactAttributes(email, {
    COMPTE_ESPACE_GESTIONNAIRE: false,
    DATE_CREATION_COMPTE_ESPACE_GESTIONNAIRE: '',
    ADMIN: false,
    NOM: lastname,
    PRENOM: firstname,
  })
}

export async function syncBrevoOwnerAdministrator(email: string, isAdministrator: boolean): Promise<void> {
  await updateBrevoContactAttributes(email, { ADMIN: isAdministrator })
}

export async function syncBrevoDataUpdated(email: string): Promise<void> {
  await updateBrevoContactAttributes(email, {
    DATE_DERNIERE_MAJ_DONNEES: new Date().toISOString().split('T')[0],
  })
}

export async function sendStudentAccountDeletedEmail(email: string, { fullName }: { fullName: string }): Promise<void> {
  await sendTemplateEmail({
    to: email,
    templateId: env.BREVO_TEMPLATE_STUDENT_ACCOUNT_DELETED,
    params: { STUDENT_FULL_NAME: fullName, STUDENT_EMAIL: email },
  })
}

export async function sendStudentAccountDeletionWarningEmail(
  email: string,
  { delay, deletionDate }: { delay: string; deletionDate: Date },
): Promise<void> {
  await sendTemplateEmail({
    to: email,
    templateId: env.BREVO_TEMPLATE_STUDENT_ACCOUNT_DELETION_WARNING,
    params: { DELAY_BEFORE_DELETION: delay, DELETION_DATE: formatLongDay(deletionDate) },
  })
}

export async function deleteBrevoContact(email: string): Promise<void> {
  const response = await fetch(`${env.BREVO_CONTACTS_API_URL}/${encodeURIComponent(email)}`, {
    method: 'DELETE',
    headers: brevoHeaders,
  })

  if (!response.ok && response.status !== 404) {
    const error = await response.text()
    throw new Error(`Échec de la suppression du contact Brevo : ${response.status} ${error}`)
  }
}
