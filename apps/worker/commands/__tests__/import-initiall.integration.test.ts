import { eq } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getTestDb } from '~/__tests__/helpers/test-db'
import { accommodations, externalSources } from '~/server/db/schema'

const mockFetch = vi.fn()
vi.stubGlobal('fetch', mockFetch)

vi.mock('~/server/services/s3', () => ({
  uploadFile: vi.fn(async ({ key }: { key: string }) => `https://s3.gra.io.cloud.ovh.net/bucket/${key}`),
  generateAccommodationKey: vi.fn((ext: string) => `accommodations/mock-uuid.${ext}`),
}))

vi.mock('~/server/lib/import/geocoder', async (importOriginal) => {
  const original = await importOriginal<typeof import('~/server/lib/import/geocoder')>()
  return {
    ...original,
    ensureCity: vi.fn(async (_postalCode: string, cityName: string) => ({ name: cityName, id: 0 })),
  }
})

const { default: command } = await import('../import-initiall')

function makeResidence(overrides: Record<string, unknown> = {}) {
  return {
    id: 1001,
    title: { rendered: 'Résidence Initiall Test' },
    link: 'https://initiall.immo/residence/test',
    acf: {
      address: {
        address: '10 Rue du Test',
        city: 'Paris',
        post_code: '75001',
        lat: 48.8566,
        lng: 2.3522,
      },
      price: '400',
      residence_full: false,
      residence_for_students_only: true,
    },
    _embedded: {},
    ...overrides,
  }
}

function mockApiPages(residences: unknown[]) {
  // Page 1 with residences
  mockFetch.mockResolvedValueOnce({
    ok: true,
    json: async () => residences,
    headers: new Headers({ 'x-wp-totalpages': '1' }),
  })
}

function mockGeocoder() {
  mockFetch.mockResolvedValueOnce({
    ok: true,
    json: async () => ({
      features: [
        {
          geometry: { type: 'Point', coordinates: [2.3522, 48.8566] },
          properties: { city: 'Paris', name: '10 Rue du Test', postcode: '75001' },
        },
      ],
    }),
  })
}

beforeEach(() => {
  mockFetch.mockReset()
})

describe('import-initiall integration', () => {
  it('creates accommodation from API data', async () => {
    const db = getTestDb()

    mockApiPages([makeResidence()])
    mockGeocoder()

    const result = await command.execute({ verbose: true })

    expect(result.created).toBe(1)

    const sources = await db.select().from(externalSources).where(eq(externalSources.sourceId, '1001'))
    expect(sources).toHaveLength(1)

    const [created] = await db.select().from(accommodations).where(eq(accommodations.id, sources[0].accommodationId))
    expect(created).toBeDefined()
    expect(created!.name).toBe('Initiall Test')
  })

  it('slug must not change on re-import with same name', async () => {
    const db = getTestDb()

    const residence = makeResidence({ id: 2001, title: { rendered: 'Résidence Stabilité Initiall' } })

    // First import: create
    mockApiPages([residence])
    mockGeocoder()

    await command.execute({})

    const sources = await db.select().from(externalSources).where(eq(externalSources.sourceId, '2001'))
    expect(sources).toHaveLength(1)

    const [created] = await db.select().from(accommodations).where(eq(accommodations.id, sources[0].accommodationId))
    const originalSlug = created!.slug

    // Second import: update (same id, same name)
    mockApiPages([residence])
    mockGeocoder()

    const result = await command.execute({})
    expect(result.updated).toBe(1)

    const [updated] = await db.select().from(accommodations).where(eq(accommodations.id, created!.id))
    expect(updated!.slug).toBe(originalSlug)
  })

  it('échoue au lieu de se déclarer réussi quand une page de l’API est en erreur', async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, status: 503, json: async () => ({}), headers: new Headers() })

    await expect(command.execute({})).rejects.toThrow('page 1 en erreur (503)')
  })

  it('ne réimporte pas la galerie d’une résidence qui a déjà des images', async () => {
    const db = getTestDb()
    const residence = makeResidence({ id: 3001, acf: { ...makeResidence().acf, gallery: [{ url: 'https://initiall.immo/a.jpg' }] } })
    // Réponses selon l'URL : l'ordre des appels au géocodeur n'a pas d'importance ici (coordonnées fournies).
    mockFetch.mockImplementation(async (url: string) => {
      if (url.startsWith('https://initiall.immo/wp-json')) {
        return { ok: true, json: async () => [residence], headers: new Headers({ 'x-wp-totalpages': '1' }) }
      }
      if (url.endsWith('/a.jpg')) {
        return { ok: true, headers: new Headers({ 'content-type': 'image/jpeg' }), arrayBuffer: async () => new ArrayBuffer(8) }
      }
      return { ok: false, status: 404, json: async () => ({}), headers: new Headers() }
    })

    await command.execute({})
    const [source] = await db.select().from(externalSources).where(eq(externalSources.sourceId, '3001'))
    const [first] = await db.select().from(accommodations).where(eq(accommodations.id, source!.accommodationId))
    expect(first!.imagesUrls).toHaveLength(1)

    // Second passage : la galerie n'est ni retéléchargée ni remplacée.
    await command.execute({})
    const [second] = await db.select().from(accommodations).where(eq(accommodations.id, source!.accommodationId))
    expect(second!.imagesUrls).toEqual(first!.imagesUrls)
    expect(mockFetch.mock.calls.filter(([url]) => String(url).endsWith('/a.jpg'))).toHaveLength(1)
  })
})
