import { and, eq, type SQL } from 'drizzle-orm'
import { accommodationAddresses } from '~/server/db/schema/accommodation-addresses'
import type { DbOrTx } from '~/server/lib/typologies'

export type TMainAddressData = {
  address?: string | null
  /** Facultatif pour une mise à jour (le code connu est gardé), obligatoire pour créer l'adresse. */
  postalCode?: string
  cityId?: number | null
  /** Absent quand le géocodage n'a rien donné de sûr. */
  geom?: SQL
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
  const [existing] = await tx
    .select({ id: accommodationAddresses.id })
    .from(accommodationAddresses)
    .where(and(eq(accommodationAddresses.accommodationId, accommodationId), eq(accommodationAddresses.isMain, true)))
    .limit(1)

  if (!existing) {
    const { postalCode } = data
    if (!postalCode) throw new Error(`Adresse principale sans code postal pour la résidence ${accommodationId}`)
    await tx.insert(accommodationAddresses).values({ accommodationId, isMain: true, ...data, postalCode })
    return
  }

  const patch = omitNullish(data)
  if (Object.keys(patch).length === 0) return
  await tx.update(accommodationAddresses).set(patch).where(eq(accommodationAddresses.id, existing.id))
}
