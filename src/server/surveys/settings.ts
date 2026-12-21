import { eq } from 'drizzle-orm'
import { db } from '~/server/db'
import { SURVEY_KEYS, surveySettings, type TSurveyKey } from '~/server/db/schema/survey-settings'

export type TSurveySetting = { survey: TSurveyKey; enabled: boolean; endDate: string | null }

export async function getSurveySetting(survey: TSurveyKey): Promise<TSurveySetting> {
  const row = await db.query.surveySettings.findFirst({
    where: eq(surveySettings.survey, survey),
    columns: { enabled: true, endDate: true },
  })
  return { survey, enabled: row?.enabled ?? false, endDate: row?.endDate ?? null }
}

export async function listSurveySettings(): Promise<TSurveySetting[]> {
  return Promise.all(SURVEY_KEYS.map(getSurveySetting))
}

export const isSurveyActive = async (survey: TSurveyKey): Promise<boolean> => (await getSurveySetting(survey)).enabled

export async function updateSurveySetting(
  survey: TSurveyKey,
  patch: { enabled?: boolean; endDate?: string | null },
  userId: string,
): Promise<void> {
  const values = { ...patch, updatedByUserId: userId, updatedAt: new Date() }
  await db
    .insert(surveySettings)
    .values({ survey, ...values })
    .onConflictDoUpdate({ target: surveySettings.survey, set: values })
}
