import { and, eq, type SQL, sql } from 'drizzle-orm'
import { accommodationAddresses } from '~/server/db/schema/accommodation-addresses'
import type { DbOrTx } from '~/server/lib/typologies'

export type TMainAddressData = {
  address?: string | null
  /** Facultatif pour une mise à jour : le code connu est gardé. */
  postalCode?: string
  cityId?: number | null
  /** Absent quand le géocodage n'a rien donné de sûr. */
  geom?: SQL
  /** `geom` n'est que le centre de la commune (BAN indisponible) : il ne remplace pas un point connu. */
  geomIsApproximate?: boolean
}

/** Retire les champs absents : ils ne doivent pas écraser une valeur déjà connue. */
export const omitNullish = <T extends Record<string, unknown>>(data: T): Partial<T> =>
  Object.fromEntries(Object.entries(data).filter(([, value]) => value != null)) as Partial<T>

/**
 * Écrit l'adresse principale d'une résidence importée, sans jamais effacer ce que l'import ne sait
 * pas fournir. Un géocodage en échec (API indisponible, adresse ambiguë) arrive sans `geom` : on
 * garde alors les coordonnées connues, faute de quoi la résidence disparaît des pages publiques
 * (`geom IS NOT NULL`) et des alertes (`ST_Intersects`). Les adresses secondaires ne sont pas touchées.
 */
export async function upsertMainAddress(tx: DbOrTx, accommodationId: number, data: TMainAddressData): Promise<void> {
  const { geomIsApproximate, ...fields } = data
  const [existing] = await tx
    .select({ id: accommodationAddresses.id, hasGeom: sql<boolean>`${accommodationAddresses.geom} IS NOT NULL` })
    .from(accommodationAddresses)
    .where(and(eq(accommodationAddresses.accommodationId, accommodationId), eq(accommodationAddresses.isMain, true)))
    .limit(1)

  if (!existing) {
    // Sans code postal connu (cas extrême : adresse principale disparue), une chaîne vide plutôt
    // qu'un échec de toute la mise à jour de la résidence.
    await tx.insert(accommodationAddresses).values({ accommodationId, isMain: true, ...fields, postalCode: fields.postalCode ?? '' })
    return
  }

  const patch = omitNullish(fields)
  if (geomIsApproximate && existing.hasGeom) delete patch.geom
  if (Object.keys(patch).length === 0) return
  await tx.update(accommodationAddresses).set(patch).where(eq(accommodationAddresses.id, existing.id))
}
