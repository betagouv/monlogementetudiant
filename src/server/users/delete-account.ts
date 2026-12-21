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
  const [deleted] = await db
    .delete(user)
    .where(eq(user.id, userId))
    .returning({ id: user.id, email: user.email, role: user.role, name: user.name, firstname: user.firstname, lastname: user.lastname })
  if (!deleted) return null

  if (notify && deleted.role === 'user') {
    const fullName = `${deleted.firstname} ${deleted.lastname}`.trim() || deleted.name
    await sendDeletionConfirmation(deleted.email, fullName)
  }
  await removeBrevoContact(deleted.email)
  return { id: deleted.id, email: deleted.email }
}

async function sendDeletionConfirmation(email: string, fullName: string): Promise<void> {
  try {
    await sendStudentAccountDeletedEmail(email, { fullName })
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
