import postgres from 'postgres'
import { env } from '~/server/env'

export type TCommandLock = { release: () => Promise<void> }

type TLockConnection = postgres.Sql

// `max_lifetime` vaut par défaut 30 à 60 min dans postgres.js : la connexion serait recyclée en
// cours de commande, et le verrou de session libéré avec elle. On la garde pour toute la commande.
const connectForLock = (): TLockConnection =>
  postgres(env.DATABASE_URL, { max: 1, max_lifetime: null, idle_timeout: 0, connection: { application_name: 'mle-cli:lock' } })

/**
 * Verrou consultatif de session, tenu par une connexion dédiée pendant toute la commande : en
 * production, chaque cron tourne dans un one-off Scalingo détaché, que la file Graphile ne voit
 * plus une fois lancé. Sans ce verrou, un import plus long que son intervalle (Fac-Habitat : jusqu'à
 * 24 min pour un passage toutes les 30) se chevauchait avec le suivant et créait des doublons.
 *
 * Renvoie `null` si une autre exécution de la même commande tient déjà le verrou. Fermer la
 * connexion (ou la perdre, process tué) libère le verrou.
 */
export async function acquireCommandLock(job: string, connect: () => TLockConnection = connectForLock): Promise<TCommandLock | null> {
  const conn = connect()
  try {
    const [row] = await conn<{ locked: boolean }[]>`select pg_try_advisory_lock(hashtext(${`cli:${job}`})) as locked`
    if (!row?.locked) {
      await conn.end()
      return null
    }
    return { release: () => conn.end() }
  } catch (error) {
    await conn.end()
    throw error
  }
}
