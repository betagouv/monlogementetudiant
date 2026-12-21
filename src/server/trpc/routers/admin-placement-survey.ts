import { z } from 'zod'
import { getPlacementSurveyStats, listPlacementSurveyRows, PLACEMENT_STATUS_FILTERS } from '~/server/placement-survey/admin'
import { adminProcedure, createTRPCRouter } from '../init'

export const adminPlacementSurveyRouter = createTRPCRouter({
  list: adminProcedure
    .input(
      z.object({
        status: z.enum(PLACEMENT_STATUS_FILTERS).default('all'),
        search: z.string().max(200).optional(),
        page: z.number().int().positive().default(1),
      }),
    )
    .query(({ input }) => listPlacementSurveyRows(input)),

  stats: adminProcedure.query(() => getPlacementSurveyStats()),
})
