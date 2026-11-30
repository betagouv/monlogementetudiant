import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { captureAvailabilitySnapshot, loadAvailabilityByOwner } from '~/server/admin/availability-follow-up'
import { closeDb, db } from '~/server/db'
import { importJobs } from '~/server/db/schema'

interface CaptureAvailabilitySnapshotOptions {
  dryRun?: boolean
  date?: string
}

export const ZSnapshotDate = z.iso
  .date({ message: 'La date du relevé doit être au format AAAA-MM-JJ' })
  .refine((date) => date <= new Date().toISOString().slice(0, 10), { message: 'La date du relevé ne peut pas être dans le futur' })

export async function captureAvailabilitySnapshotCommand(options: CaptureAvailabilitySnapshotOptions): Promise<void> {
  const parsedDate = options.date === undefined ? undefined : ZSnapshotDate.safeParse(options.date)
  if (parsedDate && !parsedDate.success) throw new Error(parsedDate.error.issues[0]?.message ?? 'Date du relevé invalide')
  const capturedOnOverride = parsedDate?.data

  console.log(
    capturedOnOverride
      ? `⏳ Relevé du suivi des disponibilités, enregistré au ${capturedOnOverride} (remplace un relevé existant à cette date)...`
      : '⏳ Relevé du suivi des disponibilités...',
  )

  if (options.dryRun) {
    try {
      const rows = await loadAvailabilityByOwner()
      console.log(`\n  [dry-run] ${rows.length} gestionnaire(s) seraient relevés`)
    } finally {
      await closeDb()
    }
    return
  }

  const [job] = await db
    .insert(importJobs)
    .values({
      type: 'availability-snapshot',
      status: 'running',
      source: 'availability-snapshot',
      createdBy: 'cron',
      startedAt: new Date(),
    })
    .returning({ id: importJobs.id })

  try {
    const { capturedOn, owners } = await captureAvailabilitySnapshot(new Date(), capturedOnOverride)
    console.log(`\n  Relevé du ${capturedOn} : ${owners} gestionnaire(s)`)

    await db
      .update(importJobs)
      .set({
        status: 'done',
        endedAt: new Date(),
        updatedAt: new Date(),
        summary: { errors: [], context: { capturedOn, owners } },
      })
      .where(eq(importJobs.id, job.id))
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error)
    console.error(`\n❌ Relevé du suivi des disponibilités échoué : ${msg}`)
    await db
      .update(importJobs)
      .set({ status: 'error', endedAt: new Date(), updatedAt: new Date(), summary: { errors: [msg] } })
      .where(eq(importJobs.id, job.id))
    throw error
  } finally {
    await closeDb()
  }
}
