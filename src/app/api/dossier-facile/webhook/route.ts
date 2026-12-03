import { createHash, timingSafeEqual } from 'node:crypto'
import * as Sentry from '@sentry/nextjs'
import { and, eq, notInArray } from 'drizzle-orm'
import { NextResponse } from 'next/server'
import { DF_TENANT_STATUS_VERIFIED } from '~/enums/dossier-facile-tenant-status'
import { ZWebhookBodySchema } from '~/schemas/dossier-facile/dossier-facile-webhook'
import { db } from '~/server/db'
import { dossierFacileDocuments, dossierFacileTenants } from '~/server/db/schema'
import { env } from '~/server/env'
import { normalizeStatus } from '~/server/services/dossier-facile/sync'
import { extractWebhookData } from '~/server/services/dossier-facile/webhook'

/** Comparaison en temps constant : `!==` s'arrête au premier caractère différent et laisse deviner la clé. */
function isExpectedApiKey(received: string | null, expected: string): boolean {
  if (received === null) return false
  const receivedDigest = createHash('sha256').update(received).digest()
  const expectedDigest = createHash('sha256').update(expected).digest()
  return timingSafeEqual(receivedDigest, expectedDigest)
}

export async function POST(request: Request) {
  const apiKey = env.DOSSIERFACILE_WEBHOOK_API_KEY
  if (!apiKey) {
    console.error('[DossierFacile Webhook] DOSSIERFACILE_WEBHOOK_API_KEY is not configured')
    return NextResponse.json({ error: 'Webhook not configured' }, { status: 500 })
  }

  if (!isExpectedApiKey(request.headers.get('X-Api-Key'), apiKey)) {
    console.warn('[DossierFacile Webhook] Unauthorized request - invalid API key')
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  let body: Record<string, unknown>
  try {
    body = await request.json()
  } catch {
    console.warn('[DossierFacile Webhook] Failed to parse JSON body')
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  const parsed = ZWebhookBodySchema.safeParse(body)
  if (!parsed.success) {
    console.warn('[DossierFacile Webhook] Invalid payload:', parsed.error.issues)
    return NextResponse.json({ error: 'Invalid webhook payload' }, { status: 400 })
  }

  const { partnerCallBackType, onTenantId: tenantIdStr } = parsed.data

  // Volontairement sobre : la charge utile porte le nom du locataire, ses garants et les liens vers
  // ses pièces. La journaliser la ferait survivre hors de toute durée de conservation.
  console.log(`[DossierFacile Webhook] Received ${partnerCallBackType} for tenant ${tenantIdStr}`)

  // DELETED_ACCOUNT: delete the tenant row entirely (cascade: documents et candidatures)
  if (partnerCallBackType === 'DELETED_ACCOUNT') {
    await db.delete(dossierFacileTenants).where(eq(dossierFacileTenants.tenantId, tenantIdStr))
    console.log(`[DossierFacile Webhook] Tenant ${tenantIdStr} deleted`)
    return NextResponse.json({ ok: true })
  }

  const now = new Date()

  try {
    const data = extractWebhookData(parsed.data)

    const [existingTenant] = await db
      .select({ id: dossierFacileTenants.id })
      .from(dossierFacileTenants)
      .where(eq(dossierFacileTenants.tenantId, tenantIdStr))
      .limit(1)

    if (!existingTenant) {
      console.warn(`[DossierFacile Webhook] Tenant ${tenantIdStr} not found in DB`)
      return NextResponse.json({ ok: true })
    }

    // Hors `verified`, plus aucun gestionnaire n'a le droit d'ouvrir une pièce : on ne se contente
    // pas de bloquer la lecture, on vide le cache. Une revalidation par DossierFacile le repeuple.
    const isVerified = data.status === DF_TENANT_STATUS_VERIFIED

    await db
      .update(dossierFacileTenants)
      .set({
        status: data.status,
        url: isVerified ? data.url : null,
        pdfUrl: isVerified ? data.pdfUrl : null,
        name: data.name,
        guarantorCount: data.guarantorCount,
        updatedAt: now,
        lastSyncedAt: now,
      })
      .where(eq(dossierFacileTenants.tenantId, tenantIdStr))

    if (!isVerified) {
      await db.delete(dossierFacileDocuments).where(eq(dossierFacileDocuments.tenantId, existingTenant.id))
    } else if (data.documents.length > 0) {
      const upsertedIds: string[] = []
      for (const doc of data.documents) {
        const [upserted] = await db
          .insert(dossierFacileDocuments)
          .values({
            tenantId: existingTenant.id,
            ownerType: doc.ownerType,
            documentCategory: doc.documentCategory,
            documentSubCategory: doc.documentSubCategory,
            documentStatus: doc.documentStatus,
            url: doc.url,
          })
          .onConflictDoUpdate({
            target: [
              dossierFacileDocuments.tenantId,
              dossierFacileDocuments.ownerType,
              dossierFacileDocuments.documentCategory,
              dossierFacileDocuments.documentSubCategory,
            ],
            set: {
              documentStatus: doc.documentStatus,
              url: doc.url,
            },
          })
          .returning({ id: dossierFacileDocuments.id })
        if (upserted) upsertedIds.push(upserted.id)
      }

      // Remove stale documents no longer in the webhook payload
      if (upsertedIds.length > 0) {
        await db
          .delete(dossierFacileDocuments)
          .where(and(eq(dossierFacileDocuments.tenantId, existingTenant.id), notInArray(dossierFacileDocuments.id, upsertedIds)))
      }
    }

    console.log(
      `[DossierFacile Webhook] ${partnerCallBackType} for tenant ${tenantIdStr} — status: ${data.status}, documents: ${data.documents.length}`,
    )
    return NextResponse.json({ ok: true })
  } catch (error) {
    Sentry.captureException(error, {
      tags: { route: 'dossierfacile-webhook', callbackType: partnerCallBackType },
      extra: { tenantId: tenantIdStr },
    })
    console.error(`[DossierFacile Webhook] Error extracting data for ${tenantIdStr}, falling back to status-only update:`, error)

    const fallbackStatus = normalizeStatus(partnerCallBackType)
    if (fallbackStatus) {
      await db
        .update(dossierFacileTenants)
        .set({ status: fallbackStatus, updatedAt: now })
        .where(eq(dossierFacileTenants.tenantId, tenantIdStr))
    }

    return NextResponse.json({ ok: true })
  }
}
