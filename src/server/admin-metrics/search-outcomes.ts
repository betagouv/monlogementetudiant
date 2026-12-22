import { addMonths, format } from 'date-fns'
import { sql } from 'drizzle-orm'
import { ESearchOutcomeAnswer, ESearchOutcomeSource } from '~/enums/search-outcome'
import type { TMonthRange } from '~/schemas/admin-metrics/month-range'
import { monthStart } from '~/server/admin-metrics/months'
import { db } from '~/server/db'

export type TSearchOutcomeStats = {
  alertEmails: {
    answered: number
    foundViaMle: number
    foundElsewhere: number
    stillSearching: number
    noLongerSearching: number
    fromExpiryReminder: number
    fromDeactivation: number
  }
  contactSurvey: { sent: number; answered: number; yes: number; no: number }
  studentsHousedViaMle: number
}

export const getSearchOutcomeStats = async (range: TMonthRange): Promise<TSearchOutcomeStats> => {
  const from = monthStart(range.from).toISOString()
  const to = monthStart(format(addMonths(new Date(`${range.to}-01T00:00:00`), 1), 'yyyy-MM')).toISOString()
  const within = (column: string) => sql`${sql.raw(column)} >= ${from}::timestamptz AND ${sql.raw(column)} < ${to}::timestamptz`

  const [row = {}] = await db.execute<Record<string, number>>(sql`
    SELECT
      (SELECT count(*) FROM student_search_outcome WHERE ${within('answered_at')})::int AS answered,
      (SELECT count(*) FROM student_search_outcome WHERE ${within('answered_at')} AND answer = ${ESearchOutcomeAnswer.FOUND_VIA_MLE})::int AS found_via_mle,
      (SELECT count(*) FROM student_search_outcome WHERE ${within('answered_at')} AND answer = ${ESearchOutcomeAnswer.FOUND_ELSEWHERE})::int AS found_elsewhere,
      (SELECT count(*) FROM student_search_outcome WHERE ${within('answered_at')} AND answer = ${ESearchOutcomeAnswer.STILL_SEARCHING})::int AS still_searching,
      (SELECT count(*) FROM student_search_outcome WHERE ${within('answered_at')} AND answer = ${ESearchOutcomeAnswer.NO_LONGER_SEARCHING})::int AS no_longer_searching,
      (SELECT count(*) FROM student_search_outcome WHERE ${within('answered_at')} AND source = ${ESearchOutcomeSource.EXPIRY_REMINDER})::int AS from_expiry_reminder,
      (SELECT count(*) FROM student_search_outcome WHERE ${within('answered_at')} AND source = ${ESearchOutcomeSource.DEACTIVATION})::int AS from_deactivation,
      (SELECT count(*) FROM contact_request WHERE ${within('outcome_survey_sent_at')})::int AS survey_sent,
      (SELECT count(*) FROM contact_request WHERE ${within('student_answered_at')} AND student_housing_obtained IS NOT NULL)::int AS survey_answered,
      (SELECT count(*) FROM contact_request WHERE ${within('student_answered_at')} AND student_housing_obtained)::int AS survey_yes,
      (SELECT count(*) FROM contact_request WHERE ${within('student_answered_at')} AND student_housing_obtained = false)::int AS survey_no,
      (
        SELECT count(DISTINCT student) FROM (
          SELECT coalesce('u:' || user_id, 'o:' || id) AS student FROM student_search_outcome
          WHERE ${within('answered_at')} AND answer = ${ESearchOutcomeAnswer.FOUND_VIA_MLE}
          UNION ALL
          SELECT coalesce('u:' || user_id, 'c:' || id) FROM contact_request
          WHERE ${within('student_answered_at')} AND student_housing_obtained
        ) housed
      )::int AS students_housed_via_mle
  `)
  const value = (key: string) => Number(row[key] ?? 0)

  return {
    alertEmails: {
      answered: value('answered'),
      foundViaMle: value('found_via_mle'),
      foundElsewhere: value('found_elsewhere'),
      stillSearching: value('still_searching'),
      noLongerSearching: value('no_longer_searching'),
      fromExpiryReminder: value('from_expiry_reminder'),
      fromDeactivation: value('from_deactivation'),
    },
    contactSurvey: { sent: value('survey_sent'), answered: value('survey_answered'), yes: value('survey_yes'), no: value('survey_no') },
    studentsHousedViaMle: value('students_housed_via_mle'),
  }
}
