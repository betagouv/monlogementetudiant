import { eq } from 'drizzle-orm'
import { ESearchOutcomeAnswer, type ESearchOutcomeSource } from '~/enums/search-outcome'
import { db } from '~/server/db'
import { studentSearchOutcomes, user } from '~/server/db/schema'
import { env } from '~/server/env'
import { createSearchOutcomeToken, verifySearchOutcomeToken } from '~/server/student/search-outcome-token'

export const SEARCH_OUTCOME_PATH = '/alerte-logement/ma-recherche'

export type TSearchOutcomeUrls = {
  foundViaMleUrl: string
  foundElsewhereUrl: string
  stillSearchingUrl: string
  noLongerSearchingUrl: string
}

export const buildSearchOutcomeUrls = (userId: string, source: ESearchOutcomeSource): TSearchOutcomeUrls => {
  const token = encodeURIComponent(createSearchOutcomeToken(userId, source))
  const url = (answer: ESearchOutcomeAnswer) => `${env.BASE_URL}${SEARCH_OUTCOME_PATH}?jeton=${token}&reponse=${answer}`
  return {
    foundViaMleUrl: url(ESearchOutcomeAnswer.FOUND_VIA_MLE),
    foundElsewhereUrl: url(ESearchOutcomeAnswer.FOUND_ELSEWHERE),
    stillSearchingUrl: url(ESearchOutcomeAnswer.STILL_SEARCHING),
    noLongerSearchingUrl: url(ESearchOutcomeAnswer.NO_LONGER_SEARCHING),
  }
}

export async function findSearchOutcome(token: string): Promise<{ answer: ESearchOutcomeAnswer | null } | null> {
  const grant = verifySearchOutcomeToken(token)
  if (!grant) return null

  const [row] = await db
    .select({ answer: studentSearchOutcomes.answer })
    .from(user)
    .leftJoin(studentSearchOutcomes, eq(studentSearchOutcomes.userId, user.id))
    .where(eq(user.id, grant.userId))
    .limit(1)
  return row ? { answer: row.answer } : null
}

export type TSearchOutcomeAnswerResult = 'saved' | 'invalid_token' | 'not_found'

export async function saveSearchOutcomeAnswer(token: string, answer: ESearchOutcomeAnswer): Promise<TSearchOutcomeAnswerResult> {
  const grant = verifySearchOutcomeToken(token)
  if (!grant) return 'invalid_token'

  const [account] = await db.select({ id: user.id }).from(user).where(eq(user.id, grant.userId)).limit(1)
  if (!account) return 'not_found'

  const answeredAt = new Date()
  await db
    .insert(studentSearchOutcomes)
    .values({ userId: grant.userId, answer, source: grant.source, answeredAt })
    .onConflictDoUpdate({ target: studentSearchOutcomes.userId, set: { answer, source: grant.source, answeredAt } })
  return 'saved'
}
