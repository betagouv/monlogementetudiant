import * as Sentry from '@sentry/nextjs'
import { NextResponse } from 'next/server'
import { env } from '~/server/env'
import { ingestBrevoWebhook, isAuthorizedBrevoWebhook } from '~/server/services/brevo-webhook'

/**
 * Webhook transactionnel Brevo : statut de remise et d'ouverture des relances gestionnaires.
 * Remplace la lecture de l'API d'événements Brevo, limitée à quelques requêtes par minute.
 */
export async function POST(request: Request) {
  const token = env.BREVO_WEBHOOK_TOKEN
  if (!token) {
    console.error('[Brevo Webhook] BREVO_WEBHOOK_TOKEN non configuré')
    return NextResponse.json({ error: 'Webhook not configured' }, { status: 500 })
  }

  if (!isAuthorizedBrevoWebhook(request.headers.get('authorization'), token)) {
    console.warn('[Brevo Webhook] Requête refusée : jeton invalide')
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  try {
    const result = await ingestBrevoWebhook(body)
    if (!result) {
      // Pas de journalisation de la charge utile : elle porte l'adresse du destinataire.
      console.warn('[Brevo Webhook] Charge utile inattendue')
      return NextResponse.json({ error: 'Invalid webhook payload' }, { status: 400 })
    }
    return NextResponse.json({ ok: true, ...result })
  } catch (error) {
    // Réponse en erreur : Brevo retente l'envoi plus tard.
    Sentry.captureException(error, { tags: { route: 'brevo-webhook' } })
    console.error('[Brevo Webhook] Enregistrement impossible', error)
    return NextResponse.json({ error: 'Internal error' }, { status: 500 })
  }
}
