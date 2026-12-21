import { getAnnualUpdateStats, listKeyInfoSnapshots, takeKeyInfoSnapshot } from '~/server/annual-update/service'
import { adminProcedure, createTRPCRouter } from '../init'

export const adminAnnualUpdateRouter = createTRPCRouter({
  stats: adminProcedure.query(() => getAnnualUpdateStats()),
  snapshots: adminProcedure.query(() => listKeyInfoSnapshots()),
  takeSnapshot: adminProcedure.mutation(({ ctx }) => takeKeyInfoSnapshot('manual', ctx.session.user.id)),
})
