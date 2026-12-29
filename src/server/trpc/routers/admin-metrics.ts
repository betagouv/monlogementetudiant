import { z } from 'zod'
import { ZMonth, ZMonthRange } from '~/schemas/admin-metrics/month-range'
import { getCandidaturesSeries } from '~/server/admin-metrics/candidatures'
import { getContactDeactivationReasonStats } from '~/server/admin-metrics/contact-deactivation-reasons'
import { getContactPathSeries, getOwnersToTarget } from '~/server/admin-metrics/contact-path'
import { getOwnerModeration } from '~/server/admin-metrics/moderation'
import { getSearchOutcomeStats } from '~/server/admin-metrics/search-outcomes'
import { getSocialHousingClicks, getSocialHousingScope } from '~/server/admin-metrics/social-housing'
import { getStudentSeries } from '~/server/admin-metrics/students'
import { getCityMetrics } from '~/server/admin-metrics/territories'
import { adminProcedure, createTRPCRouter } from '../init'

const rangeInput = z.object({ range: ZMonthRange })
const monthInput = z.object({ month: ZMonth })

export const adminMetricsRouter = createTRPCRouter({
  candidatures: adminProcedure.input(rangeInput).query(({ input }) => getCandidaturesSeries(input.range)),
  students: adminProcedure.input(rangeInput).query(({ input }) => getStudentSeries(input.range)),
  searchOutcomes: adminProcedure.input(rangeInput).query(({ input }) => getSearchOutcomeStats(input.range)),
  contactDeactivationReasons: adminProcedure.input(rangeInput).query(({ input }) => getContactDeactivationReasonStats(input.range)),
  contactPath: adminProcedure.input(rangeInput).query(({ input }) => getContactPathSeries(input.range)),
  ownersToTarget: adminProcedure.query(() => getOwnersToTarget()),
  moderation: adminProcedure.input(monthInput).query(({ input }) => getOwnerModeration(input.month)),
  socialHousingScope: adminProcedure.query(() => getSocialHousingScope()),
  socialHousingClicks: adminProcedure.input(rangeInput).query(({ input }) => getSocialHousingClicks(input.range)),
  cities: adminProcedure.input(monthInput).query(({ input }) => getCityMetrics(input.month)),
})
