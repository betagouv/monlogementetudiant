import { z } from 'zod'
import { takeKeyInfoSnapshot } from '~/server/annual-update/service'
import { SURVEY_KEYS } from '~/server/db/schema/survey-settings'
import { getSurveySetting, listSurveySettings, updateSurveySetting } from '~/server/surveys/settings'
import { adminProcedure, createTRPCRouter } from '../init'

export const adminSurveySettingsRouter = createTRPCRouter({
  list: adminProcedure.query(() => listSurveySettings()),

  update: adminProcedure
    .input(
      z.object({
        survey: z.enum(SURVEY_KEYS),
        enabled: z.boolean().optional(),
        endDate: z.iso.date({ message: 'Veuillez saisir une date valide' }).nullable().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { survey, ...patch } = input
      const wasEnabled = (await getSurveySetting(survey)).enabled
      await updateSurveySetting(survey, patch, ctx.session.user.id)
      if (survey === 'annual_update' && patch.enabled && !wasEnabled) {
        await takeKeyInfoSnapshot('activation', ctx.session.user.id)
      }
    }),
})
