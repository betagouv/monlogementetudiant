import type postgres from 'postgres'
import { describe, expect, it, vi } from 'vitest'
import { acquireCommandLock } from '../command-lock'

const fakeConnection = (locked: boolean) => {
  const end = vi.fn().mockResolvedValue(undefined)
  const query = vi.fn().mockResolvedValue([{ locked }])
  const conn = Object.assign((strings: TemplateStringsArray, ...values: unknown[]) => query(strings.join('?'), values), { end })
  return { conn: conn as unknown as postgres.Sql, query, end }
}

describe('acquireCommandLock', () => {
  it('prend un verrou propre à la commande et le garde jusqu’à la libération', async () => {
    const { conn, query, end } = fakeConnection(true)

    const lock = await acquireCommandLock('import fac-habitat', () => conn)

    expect(lock).not.toBeNull()
    expect(query).toHaveBeenCalledWith(expect.stringContaining('pg_try_advisory_lock'), ['cli:import fac-habitat'])
    expect(end).not.toHaveBeenCalled()

    await lock!.release()
    expect(end).toHaveBeenCalledOnce()
  })

  it('renvoie null et ferme sa connexion quand une autre exécution tient le verrou', async () => {
    const { conn, end } = fakeConnection(false)

    expect(await acquireCommandLock('import fac-habitat', () => conn)).toBeNull()
    expect(end).toHaveBeenCalledOnce()
  })
})
