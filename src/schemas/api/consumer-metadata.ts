import { z } from 'zod'

/** Nom de campagne Matomo : minuscules, chiffres et tirets (il finit dans l'URL `mtm_campaign`). */
export const ZTrackingCampaign = z
  .string()
  .trim()
  .max(50, { message: 'La campagne ne doit pas dépasser 50 caractères' })
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, { message: 'La campagne ne doit contenir que des minuscules, chiffres et tirets' })

/**
 * Métadonnées d'un consommateur de l'API v1, stockées en JSON dans `apikey.metadata`.
 * `trackingCampaign` : si renseignée, les liens de candidature renvoyés par l'API pointent vers la fiche
 * résidence de Mon Logement Étudiant, avec ce nom de campagne Matomo, au lieu du site du gestionnaire.
 */
export const ZConsumerMetadata = z.object({
  contact: z.string().optional().catch(undefined),
  description: z.string().optional().catch(undefined),
  trackingCampaign: ZTrackingCampaign.optional().catch(undefined),
})
export type TConsumerMetadata = z.infer<typeof ZConsumerMetadata>

/**
 * Lit les métadonnées telles que stockées : JSON en chaîne, JSON doublement sérialisé (anciennes clés
 * Better Auth) ou objet déjà décodé. Toute forme inattendue donne des métadonnées vides.
 */
export const parseConsumerMetadata = (raw: unknown): TConsumerMetadata => {
  let value = raw
  for (let i = 0; i < 2 && typeof value === 'string'; i++) {
    try {
      value = JSON.parse(value)
    } catch {
      return {}
    }
  }
  const result = ZConsumerMetadata.safeParse(value)
  return result.success ? result.data : {}
}
