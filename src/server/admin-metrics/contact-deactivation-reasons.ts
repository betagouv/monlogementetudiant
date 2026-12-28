import { addMonths, format } from 'date-fns'
import { sql } from 'drizzle-orm'
import { EContactDeactivationReason } from '~/enums/contact-deactivation-reason'
import type { TMonthRange } from '~/schemas/admin-metrics/month-range'
import { monthStart } from '~/server/admin-metrics/months'
import { db } from '~/server/db'

export type TContactDeactivationReasonStats = {
  answered: number
  owners: number
  noAvailability: number
  tooManyRequests: number
  otherChannel: number
}

export const getContactDeactivationReasonStats = async (range: TMonthRange): Promise<TContactDeactivationReasonStats> => {
  const from = monthStart(range.from).toISOString()
  const to = monthStart(format(addMonths(new Date(`${range.to}-01T00:00:00`), 1), 'yyyy-MM')).toISOString()

  const [row = {}] = await db.execute<Record<string, number>>(sql`
    SELECT
      count(*)::int AS answered,
      count(DISTINCT owner_id)::int AS owners,
      count(*) FILTER (WHERE reason = ${EContactDeactivationReason.NO_AVAILABILITY})::int AS no_availability,
      count(*) FILTER (WHERE reason = ${EContactDeactivationReason.TOO_MANY_REQUESTS})::int AS too_many_requests,
      count(*) FILTER (WHERE reason = ${EContactDeactivationReason.OTHER_CHANNEL})::int AS other_channel
    FROM owner_contact_deactivation_reason
    WHERE answered_at >= ${from}::timestamptz AND answered_at < ${to}::timestamptz
  `)
  const value = (key: string) => Number(row[key] ?? 0)

  return {
    answered: value('answered'),
    owners: value('owners'),
    noAvailability: value('no_availability'),
    tooManyRequests: value('too_many_requests'),
    otherChannel: value('other_channel'),
  }
}
