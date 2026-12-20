import { TRPCError } from '@trpc/server'
import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { ZUpdateStudentProfileInput } from '~/schemas/student/update-profile'
import { db } from '~/server/db'
import { budgetSimulations, housingAidSimulations, studentAlerts } from '~/server/db/schema'
import { user } from '~/server/db/schema/auth'
import { deleteUserAccount } from '~/server/users/delete-account'
import { createTRPCRouter, userProcedure } from '../init'

export const studentRouter = createTRPCRouter({
  /** Tâches de la to-do déduites des données enregistrées : elles passent en « terminé » sans action manuelle. */
  todoStatus: userProcedure.query(async ({ ctx }) => {
    const userId = ctx.session.user.id
    const [aidSimulation, budgetSimulation, alert] = await Promise.all([
      db.select({ id: housingAidSimulations.id }).from(housingAidSimulations).where(eq(housingAidSimulations.userId, userId)).limit(1),
      db.select({ id: budgetSimulations.id }).from(budgetSimulations).where(eq(budgetSimulations.userId, userId)).limit(1),
      db.select({ id: studentAlerts.id }).from(studentAlerts).where(eq(studentAlerts.userId, userId)).limit(1),
    ])

    return {
      hasHousingAidSimulation: aidSimulation.length > 0,
      hasBudgetSimulation: budgetSimulation.length > 0,
      hasHousingAlert: alert.length > 0,
    }
  }),

  getProfile: userProcedure.query(async ({ ctx }) => {
    const [row] = await db
      .select({
        firstname: user.firstname,
        lastname: user.lastname,
        email: user.email,
        phone: user.phone,
        birthdate: user.birthdate,
        scholarshipStatus: user.scholarshipStatus,
        scholarshipType: user.scholarshipType,
        isWorkStudy: user.isWorkStudy,
        studyInstitution: user.studyInstitution,
        studyYear: user.studyYear,
        similarAccommodationAlertsEnabled: user.similarAccommodationAlertsEnabled,
        favoriteAlertsEnabled: user.favoriteAlertsEnabled,
      })
      .from(user)
      .where(eq(user.id, ctx.session.user.id))

    return (
      row ?? {
        firstname: '',
        lastname: '',
        email: ctx.session.user.email,
        phone: null,
        birthdate: null,
        scholarshipStatus: null,
        scholarshipType: null,
        isWorkStudy: null,
        studyInstitution: null,
        studyYear: null,
        similarAccommodationAlertsEnabled: true,
        favoriteAlertsEnabled: true,
      }
    )
  }),

  updateProfile: userProcedure.input(ZUpdateStudentProfileInput).mutation(async ({ ctx, input }) => {
    await db
      .update(user)
      .set({
        firstname: input.firstname,
        lastname: input.lastname,
        name: `${input.firstname} ${input.lastname}`,
        phone: input.phone ?? null,
        birthdate: input.birthdate ?? null,
        scholarshipStatus: input.scholarshipStatus ?? null,
        scholarshipType: input.scholarshipStatus === 'yes' ? (input.scholarshipType ?? null) : null,
        isWorkStudy: input.isWorkStudy ?? null,
        studyInstitution: input.studyInstitution || null,
        studyYear: input.studyYear ?? null,
        updatedAt: new Date(),
      })
      .where(eq(user.id, ctx.session.user.id))

    return { success: true }
  }),

  getNotificationPreferences: userProcedure.query(async ({ ctx }) => {
    const [row] = await db
      .select({
        similarAccommodationAlertsEnabled: user.similarAccommodationAlertsEnabled,
        favoriteAlertsEnabled: user.favoriteAlertsEnabled,
      })
      .from(user)
      .where(eq(user.id, ctx.session.user.id))

    return row ?? { similarAccommodationAlertsEnabled: true, favoriteAlertsEnabled: true }
  }),

  updateNotificationPreferences: userProcedure
    .input(z.object({ similarAccommodationAlertsEnabled: z.boolean().optional(), favoriteAlertsEnabled: z.boolean().optional() }))
    .mutation(async ({ ctx, input }) => {
      const updateData: Partial<{ similarAccommodationAlertsEnabled: boolean; favoriteAlertsEnabled: boolean }> = {}
      if (input.similarAccommodationAlertsEnabled !== undefined)
        updateData.similarAccommodationAlertsEnabled = input.similarAccommodationAlertsEnabled
      if (input.favoriteAlertsEnabled !== undefined) updateData.favoriteAlertsEnabled = input.favoriteAlertsEnabled

      await db.update(user).set(updateData).where(eq(user.id, ctx.session.user.id))
      return { success: true }
    }),

  deleteAccount: userProcedure.mutation(async ({ ctx }) => {
    if (ctx.session.user.role !== 'user') {
      throw new TRPCError({ code: 'FORBIDDEN', message: 'Seul un compte étudiant peut être supprimé ici' })
    }

    await deleteUserAccount(ctx.session.user.id, { notify: true })
    return { success: true }
  }),
})
