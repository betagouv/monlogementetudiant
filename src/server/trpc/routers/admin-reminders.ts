import { TRPCError } from '@trpc/server'
import { and, desc, eq, gte, inArray, lt, sql } from 'drizzle-orm'
import { z } from 'zod'
import { type EReminderType, ZReminderType } from '~/enums/reminder-email'
import { db } from '~/server/db'
import { user } from '~/server/db/schema/auth'
import { brevoUnblockEvents } from '~/server/db/schema/brevo-unblock'
import { owners } from '~/server/db/schema/owners'
import { reminderEmailEvents, reminderEmails } from '~/server/db/schema/reminder-emails'
import { emailStatus, type TBrevoEmailStatus } from '~/server/reminders/email-status'
import { loadReminderEfficacy } from '~/server/reminders/load-reminder-efficacy'
import type { TReminderEfficacyStatus } from '~/server/reminders/reminder-efficacy'
import { BLOCKED_REASONS, fetchBlockedContacts, isBlockedReason } from '~/server/services/brevo-reminders'
import { adminProcedure, createTRPCRouter } from '../init'

const PAGE_SIZE = 25

const BREVO_ERROR_MESSAGE = 'Impossible de joindre Brevo, réessayez plus tard.'

const DAY_MS = 86_400_000

const dayOf = (date: Date) => date.toISOString().slice(0, 10)

const withBrevo = async <T>(call: () => Promise<T>): Promise<T> => {
  try {
    return await call()
  } catch (cause) {
    throw new TRPCError({ code: 'INTERNAL_SERVER_ERROR', message: BREVO_ERROR_MESSAGE, cause })
  }
}

type TRecipient = { userName: string | null; ownerId: number | null; ownerName: string | null }

const loadRecipients = async (emails: string[]): Promise<Map<string, TRecipient>> => {
  const recipients = new Map<string, TRecipient>()
  const unique = [...new Set(emails)]
  if (unique.length === 0) return recipients

  const rows = await db
    .select({
      email: sql<string>`lower(${user.email})`,
      userName: sql<string | null>`nullif(trim(concat_ws(' ', ${user.firstname}, ${user.lastname})), '')`,
      accountName: user.name,
      ownerId: user.ownerId,
      ownerName: owners.name,
    })
    .from(user)
    .leftJoin(owners, eq(owners.id, user.ownerId))
    .where(and(eq(user.role, 'owner'), inArray(sql`lower(${user.email})`, unique)))

  for (const row of rows) {
    recipients.set(row.email, {
      userName: row.userName ?? row.accountName,
      ownerId: row.ownerId,
      ownerName: row.ownerName,
    })
  }
  return recipients
}

/**
 * Relances enregistrées à l'envoi (`reminder_email`) et leurs événements Brevo reçus par webhook
 * (`reminder_email_event`). Aucune requête vers Brevo : l'API d'événements est limitée à quelques
 * requêtes par minute, qu'un affichage de cet écran suffisait à épuiser.
 */
const loadSentReminders = async ({ from, to, type }: { from: string; to: string; type?: EReminderType }) => {
  const start = new Date(`${from}T00:00:00.000Z`)
  const end = new Date(new Date(`${to}T00:00:00.000Z`).getTime() + DAY_MS)
  const rows = await db
    .select({
      messageId: reminderEmails.messageId,
      type: reminderEmails.type,
      email: sql<string>`lower(${reminderEmails.recipientEmail})`,
      sentAt: reminderEmails.sentAt,
      userName: sql<string | null>`coalesce(nullif(trim(concat_ws(' ', ${user.firstname}, ${user.lastname})), ''), ${user.name})`,
      ownerId: owners.id,
      ownerName: owners.name,
      events: sql<
        string[]
      >`coalesce(array_agg(${reminderEmailEvents.event}) filter (where ${reminderEmailEvents.event} is not null), '{}')`,
    })
    .from(reminderEmails)
    .leftJoin(user, eq(user.id, reminderEmails.userId))
    .leftJoin(owners, eq(owners.id, reminderEmails.ownerId))
    .leftJoin(reminderEmailEvents, eq(reminderEmailEvents.messageId, reminderEmails.messageId))
    .where(and(gte(reminderEmails.sentAt, start), lt(reminderEmails.sentAt, end), type ? eq(reminderEmails.type, type) : undefined))
    .groupBy(reminderEmails.id, user.id, owners.id)
    .orderBy(desc(reminderEmails.sentAt), desc(reminderEmails.id))

  return rows.map(({ events, ...row }) => ({ ...row, status: emailStatus(events) }))
}

const paginate = <T>(items: T[], page: number) => ({
  rows: items.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
  total: items.length,
  pageCount: Math.ceil(items.length / PAGE_SIZE),
})

const UNBLOCK_PAGE_SIZE = 20

const EMPTY_RECIPIENT: TRecipient = { userName: null, ownerId: null, ownerName: null }

const DELIVERED_STATUSES: TBrevoEmailStatus[] = ['delivered', 'opened', 'clicked']
const OPENED_STATUSES: TBrevoEmailStatus[] = ['opened', 'clicked']

export const adminRemindersRouter = createTRPCRouter({
  sentEmails: adminProcedure
    .input(
      z.object({
        page: z.number().default(1),
        from: z.iso.date({ message: 'Date de début invalide' }),
        to: z.iso.date({ message: 'Date de fin invalide' }),
        type: ZReminderType.optional(),
        search: z.string().optional(),
      }),
    )
    .query(async ({ input }) => {
      const term = input.search && input.search.length >= 2 ? input.search.toLowerCase() : null
      const entries = (await loadSentReminders(input)).filter((entry) => {
        if (!term) return true
        return [entry.email, entry.userName, entry.ownerName].some((value) => value?.toLowerCase().includes(term))
      })

      const efficacy = await loadReminderEfficacy(entries.map((entry) => entry.messageId))

      const resolved = entries.map((entry) => {
        const found = efficacy.get(entry.messageId)
        return {
          ...entry,
          efficacy: (found?.status ?? 'not_measured') as TReminderEfficacyStatus,
          reactionMs: found?.reactionMs ?? null,
          residencesCount: found?.residencesCount ?? null,
        }
      })

      const countBy = (predicate: (row: (typeof resolved)[number]) => boolean) => resolved.filter(predicate).length
      const summary = {
        sent: resolved.length,
        delivered: countBy((r) => DELIVERED_STATUSES.includes(r.status)),
        opened: countBy((r) => OPENED_STATUSES.includes(r.status)),
        effective: countBy((r) => r.efficacy === 'effective'),
        failed: countBy((r) => r.efficacy === 'failed'),
        pending: countBy((r) => r.efficacy === 'pending'),
      }

      return { ...paginate(resolved, input.page), summary }
    }),

  blockedContacts: adminProcedure
    .input(
      z.object({
        page: z.number().default(1),
        from: z.string(),
        to: z.string(),
        reason: z.enum(BLOCKED_REASONS).optional(),
      }),
    )
    .query(async ({ input }) => {
      const contacts = await withBrevo(fetchBlockedContacts)
      const recipients = await loadRecipients(contacts.map((c) => c.email))

      const managers = contacts
        .filter((c) => recipients.has(c.email))
        .map((c) => ({
          email: c.email,
          blockedAt: c.blockedAt,
          reason: c.reason,
          ...(recipients.get(c.email) ?? EMPTY_RECIPIENT),
        }))

      const inPeriod = managers.filter((c) => {
        const day = dayOf(c.blockedAt)
        return day >= input.from && day <= input.to
      })
      const filtered = inPeriod
        .filter((c) => !input.reason || c.reason === input.reason)
        .sort((a, b) => b.blockedAt.getTime() - a.blockedAt.getTime())

      return {
        ...paginate(filtered, input.page),
        summary: {
          blockedInPeriod: inPeriod.length,
          unsubscribedInPeriod: inPeriod.filter((c) => c.reason?.startsWith('unsubscribedVia')).length,
          totalBlocked: managers.length,
        },
      }
    }),

  unblockHistory: adminProcedure.input(z.object({ page: z.number().int().min(1).default(1) })).query(async ({ input }) => {
    const [{ total }] = await db.select({ total: sql<number>`count(*)::int` }).from(brevoUnblockEvents)
    const events = await db
      .select({
        id: brevoUnblockEvents.id,
        createdAt: brevoUnblockEvents.createdAt,
        email: brevoUnblockEvents.email,
        reason: brevoUnblockEvents.reason,
        status: brevoUnblockEvents.status,
        firstname: user.firstname,
        lastname: user.lastname,
        accountName: user.name,
      })
      .from(brevoUnblockEvents)
      .leftJoin(user, eq(user.id, brevoUnblockEvents.userId))
      .orderBy(desc(brevoUnblockEvents.createdAt), desc(brevoUnblockEvents.id))
      .limit(UNBLOCK_PAGE_SIZE)
      .offset((input.page - 1) * UNBLOCK_PAGE_SIZE)

    const rows = events.map((event) => ({
      id: event.id,
      createdAt: event.createdAt,
      email: event.email,
      userName: [event.firstname, event.lastname].filter(Boolean).join(' ').trim() || event.accountName || null,
      reason: isBlockedReason(event.reason) ? event.reason : null,
      status: event.status,
    }))
    return { rows, total, pageCount: Math.ceil(total / UNBLOCK_PAGE_SIZE) }
  }),
})
