import { describe, expect, it } from 'vitest'
import { allLimited } from './all-limited'

describe('allLimited', () => {
  it('renvoie les résultats dans l’ordre sans dépasser la concurrence demandée', async () => {
    let running = 0
    let peak = 0
    const task = (value: number) => async () => {
      running++
      peak = Math.max(peak, running)
      await new Promise((resolve) => setTimeout(resolve, 5))
      running--
      return value
    }

    const results = await allLimited([task(1), task(2), task(3), task(4), task(5)], 2)

    expect(results).toEqual([1, 2, 3, 4, 5])
    expect(peak).toBe(2)
  })

  it('propage la première erreur', async () => {
    await expect(allLimited([async () => 1, async () => Promise.reject(new Error('boom'))], 2)).rejects.toThrow('boom')
  })
})
