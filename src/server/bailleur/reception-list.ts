import { and, eq, type SQL } from 'drizzle-orm'
import { accommodations } from '~/server/db/schema/accommodations'

export const inReceptionList = (): SQL => and(eq(accommodations.published, true), eq(accommodations.acceptsApplications, true)) as SQL
