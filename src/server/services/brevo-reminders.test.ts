import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const fetchMock = vi.fn()
vi.stubGlobal('fetch', fetchMock)

const ok = (body: unknown) => ({ ok: true, status: 200, json: async () => body })

const ev = (event: string, messageId = 'm1', email = 'a@x.fr', date = '2026-03-10T08:00:00.000Z') => ({
  date,
  email,
  event,
  messageId,
  templateId: 5,
})

const urlOf = (call: unknown[]) => new URL(call[0] as string)
const dayDiff = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86_400_000

describe('brevo-reminders', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    vi.resetModules()
    vi.stubEnv('BREVO_API_KEY', 'test-api-key')
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-09'))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  describe('fetchReminderEventsFromApi', () => {
    const fetchEvents = async (args: { templateIds?: number[]; from?: string; to?: string } = {}) => {
      const { fetchReminderEventsFromApi } = await import('./brevo-reminders')
      const wait = vi.fn(async (_ms: number) => undefined)
      const result = await fetchReminderEventsFromApi({
        templateIds: args.templateIds ?? [5],
        from: args.from ?? '2026-03-01',
        to: args.to ?? '2026-03-31',
        wait,
      })
      return { result, wait }
    }

    it('découpe une plage de 200 jours en tranches de 90 jours au plus', async () => {
      fetchMock.mockResolvedValue(ok({}))

      await fetchEvents({ from: '2026-01-01', to: '2026-07-19' })

      const ranges = fetchMock.mock.calls.map((c) => ({
        start: urlOf(c).searchParams.get('startDate') as string,
        end: urlOf(c).searchParams.get('endDate') as string,
      }))
      expect(ranges.length).toBeGreaterThan(1)
      expect(ranges[0].start).toBe('2026-01-01')
      for (const r of ranges) expect(dayDiff(r.start, r.end)).toBeLessThanOrEqual(89)
      for (let i = 1; i < ranges.length; i++) expect(dayDiff(ranges[i - 1].end, ranges[i].start)).toBe(1)
      expect(ranges[ranges.length - 1].end).toBe('2026-07-19')
    })

    it('envoie la clé API, templateId et limit', async () => {
      fetchMock.mockResolvedValue(ok({}))

      await fetchEvents({ templateIds: [5, 6] })

      expect(fetchMock).toHaveBeenCalledTimes(2)
      const url = urlOf(fetchMock.mock.calls[0])
      expect(url.origin + url.pathname).toBe('https://api.brevo.com/v3/smtp/statistics/events')
      expect(url.searchParams.get('templateId')).toBe('5')
      expect(url.searchParams.get('limit')).toBe('2500')
      expect(fetchMock.mock.calls[0][1].headers['api-key']).toBe('test-api-key')
      expect(urlOf(fetchMock.mock.calls[1]).searchParams.get('templateId')).toBe('6')
    })

    it('espace les appels pour rester sous 5 requêtes par minute', async () => {
      fetchMock.mockResolvedValue(ok({}))

      const { wait } = await fetchEvents({ templateIds: [5, 6, 7] })

      expect(fetchMock).toHaveBeenCalledTimes(3)
      expect(wait).toHaveBeenCalledTimes(2)
      for (const [ms] of wait.mock.calls) expect(ms).toBeGreaterThanOrEqual(12_000)
    })

    it('attend la fenêtre suivante et réessaie sur un 429', async () => {
      fetchMock
        .mockResolvedValueOnce({ ok: false, status: 429, json: async () => ({}) })
        .mockResolvedValueOnce(ok({ events: [ev('requests')] }))

      const { result, wait } = await fetchEvents()

      expect(fetchMock).toHaveBeenCalledTimes(2)
      expect(wait).toHaveBeenCalledWith(61_000)
      expect(result).toHaveLength(1)
    })

    it('traduit les noms de l’API dans le vocabulaire du webhook et ignore les inconnus', async () => {
      fetchMock.mockResolvedValueOnce(
        ok({ events: ['requests', 'delivered', 'clicks', 'hardBounces', 'invalid', 'loadedByProxy', 'mystère'].map((e) => ev(e)) }),
      )

      const { result } = await fetchEvents()

      expect(result.map((e) => e.event)).toEqual(['request', 'delivered', 'click', 'hard_bounce', 'invalid_email', 'proxy_open'])
      expect(result[0]).toEqual({ messageId: 'm1', event: 'request', occurredAt: new Date('2026-03-10T08:00:00.000Z') })
    })

    it('pagine tant que la page est pleine', async () => {
      const full = Array.from({ length: 2500 }, (_, i) => ev('requests', `m${i}`))
      const rest = [ev('requests', 'z1'), ev('requests', 'z2'), ev('requests', 'z3')]
      fetchMock.mockResolvedValueOnce(ok({ events: full })).mockResolvedValueOnce(ok({ events: rest }))

      const { result } = await fetchEvents()

      expect(fetchMock).toHaveBeenCalledTimes(2)
      expect(urlOf(fetchMock.mock.calls[0]).searchParams.get('offset')).toBe('0')
      expect(urlOf(fetchMock.mock.calls[1]).searchParams.get('offset')).toBe('2500')
      expect(result).toHaveLength(2503)
    })

    it('lève une erreur si Brevo répond 401', async () => {
      fetchMock.mockResolvedValue({ ok: false, status: 401, json: async () => ({}) })

      await expect(fetchEvents()).rejects.toThrow('401')
    })

    it('lève une erreur si la réponse est invalide', async () => {
      fetchMock.mockResolvedValue(ok({ events: [{ foo: 'bar' }] }))

      await expect(fetchEvents()).rejects.toThrow('Réponse Brevo invalide')
    })
  })

  describe('fetchBlockedContacts', () => {
    const contact = (i: number, reason: string | undefined = 'hardBounce') => ({
      email: `User${i}@X.fr`,
      blockedAt: '2026-05-01T10:00:00.000Z',
      senderEmail: null,
      reason: { code: reason, message: 'm' },
    })

    it('lit toutes les pages', async () => {
      fetchMock
        .mockResolvedValueOnce(ok({ contacts: Array.from({ length: 100 }, (_, i) => contact(i)) }))
        .mockResolvedValueOnce(ok({ contacts: Array.from({ length: 20 }, (_, i) => contact(100 + i)) }))
      const { fetchBlockedContacts } = await import('./brevo-reminders')

      const result = await fetchBlockedContacts()

      expect(fetchMock).toHaveBeenCalledTimes(2)
      expect(urlOf(fetchMock.mock.calls[1]).searchParams.get('offset')).toBe('100')
      expect(urlOf(fetchMock.mock.calls[0]).searchParams.get('limit')).toBe('100')
      expect(result).toHaveLength(120)
      expect(result[0]).toEqual({ email: 'user0@x.fr', blockedAt: new Date('2026-05-01T10:00:00.000Z'), reason: 'hardBounce' })
    })

    it('mappe une raison inconnue ou absente vers null', async () => {
      fetchMock.mockResolvedValueOnce(ok({ contacts: [contact(1, 'weird'), { ...contact(2), reason: {} }] }))
      const { fetchBlockedContacts } = await import('./brevo-reminders')

      const result = await fetchBlockedContacts()

      expect(result.map((c) => c.reason)).toEqual([null, null])
    })

    it('accepte une raison nulle', async () => {
      fetchMock.mockResolvedValueOnce(
        ok({
          contacts: [
            { ...contact(1), reason: null },
            { ...contact(2), reason: { code: null } },
          ],
        }),
      )
      const { fetchBlockedContacts } = await import('./brevo-reminders')

      const result = await fetchBlockedContacts()

      expect(result.map((c) => c.reason)).toEqual([null, null])
    })

    it('lève une erreur si Brevo répond 401', async () => {
      fetchMock.mockResolvedValue({ ok: false, status: 401, json: async () => ({}) })
      const { fetchBlockedContacts } = await import('./brevo-reminders')

      await expect(fetchBlockedContacts()).rejects.toThrow('401')
    })
  })
})
