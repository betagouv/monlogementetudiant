type TTasks = readonly (() => PromiseLike<unknown>)[]

/**
 * `Promise.all` à concurrence bornée. Les écrans de statistiques lançaient jusqu'à 9 requêtes à la
 * fois sur un pool de 5 connexions : un seul tableau de bord d'un gros bailleur occupait tout le pool
 * d'un container et faisait attendre toutes les autres pages. Les tâches sont des fonctions, pour
 * qu'aucune requête ne parte avant son tour.
 */
export async function allLimited<const T extends TTasks>(
  tasks: T,
  limit: number,
): Promise<{ -readonly [K in keyof T]: Awaited<ReturnType<T[K]>> }> {
  const results: unknown[] = new Array(tasks.length)
  let next = 0
  const worker = async () => {
    while (next < tasks.length) {
      const index = next++
      results[index] = await tasks[index]!()
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker))
  return results as { -readonly [K in keyof T]: Awaited<ReturnType<T[K]>> }
}
