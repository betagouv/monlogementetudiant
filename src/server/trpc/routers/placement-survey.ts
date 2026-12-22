import { TRPCError } from '@trpc/server'
import { z } from 'zod'
import { ZPlacementSurveySaveInput } from '~/schemas/placement-survey'
import { getAccommodationScope } from '~/server/bailleur/accommodation-scope'
import { getOwnerForUser } from '~/server/bailleur/get-owner-for-user'
import {
  getPlacementSurveyOwner,
  getPlacementSurveyResidences,
  isPlacementSurveyActive,
  savePlacementSurvey,
  submitPlacementSurvey,
} from '~/server/placement-survey/service'
import { bailleurProcedure, createTRPCRouter } from '../init'

const surveyProcedure = bailleurProcedure('manage_residences').use(async ({ next }) => {
  if (!(await isPlacementSurveyActive())) {
    throw new TRPCError({ code: 'FORBIDDEN', message: 'L’enquête est terminée' })
  }
  return next()
})

async function resolveSurveyContext(userId: string, ownerId: number | undefined) {
  const owner = await getOwnerForUser(userId, ownerId)
  if (!owner) throw new TRPCError({ code: 'NOT_FOUND', message: 'Bailleur introuvable' })
  return { ownerId: owner.id, scope: await getAccommodationScope(userId) }
}

export const placementSurveyRouter = createTRPCRouter({
  getForm: surveyProcedure.input(z.object({ ownerId: z.number().int().positive().optional() })).query(async ({ ctx, input }) => {
    const { ownerId, scope } = await resolveSurveyContext(ctx.session.user.id, input.ownerId)
    const [residences, owner] = await Promise.all([getPlacementSurveyResidences(ownerId, scope), getPlacementSurveyOwner(ownerId)])
    return { residences, owner: owner.answer, ownerCompleted: !!owner.completedAt }
  }),

  save: surveyProcedure.input(ZPlacementSurveySaveInput).mutation(async ({ ctx, input }) => {
    const { ownerId, scope } = await resolveSurveyContext(ctx.session.user.id, input.ownerId)
    await savePlacementSurvey({ ownerId, scope, userId: ctx.session.user.id, answers: input.answers, owner: input.owner })
  }),

  submit: surveyProcedure.input(ZPlacementSurveySaveInput).mutation(async ({ ctx, input }) => {
    const { ownerId, scope } = await resolveSurveyContext(ctx.session.user.id, input.ownerId)
    return submitPlacementSurvey({ ownerId, scope, userId: ctx.session.user.id, answers: input.answers, owner: input.owner })
  }),
})
