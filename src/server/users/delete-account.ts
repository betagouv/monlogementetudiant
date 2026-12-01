import { eq } from 'drizzle-orm'
import { db } from '~/server/db'
import { user } from '~/server/db/schema/auth'
import { env } from '~/server/env'
import { deleteBrevoContact, sendStudentAccountDeletedEmail } from '~/server/services/brevo'
import { maskEmail } from '~/utils/mask-email'

export async function deleteUserAccount(
  userId: string,
  { notify = false }: { notify?: boolean } = {},
): Promise<{ id: string; email: string } | null> {
  const [deleted] = await db.delete(user).where(eq(user.id, userId)).returning({ id: user.id, email: user.email })
  if (!deleted) return null

  if (notify) await sendDeletionConfirmation(deleted.email)
  await removeBrevoContact(deleted.email)
  return deleted
}

async function sendDeletionConfirmation(email: string): Promise<void> {
  try {
    await sendStudentAccountDeletedEmail(email)
  } catch (error) {
    console.error(`Échec de l'envoi de la confirmation de suppression à ${maskEmail(email)}`, error)
  }
}

async function removeBrevoContact(email: string): Promise<void> {
  if (env.NEXT_PUBLIC_APP_ENV !== 'production') {
    console.info(`[${env.NEXT_PUBLIC_APP_ENV}] suppression du contact Brevo ignorée pour ${maskEmail(email)}`)
    return
  }

  try {
    await deleteBrevoContact(email)
  } catch (error) {
    console.error(`Échec de la suppression du contact Brevo pour ${maskEmail(email)}`, error)
  }
}
