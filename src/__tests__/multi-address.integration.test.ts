import { eq, sql } from 'drizzle-orm'
import { beforeEach, describe, expect, it } from 'vitest'
import { accommodationAddresses } from '../server/db/schema/accommodation-addresses'
import { accommodations } from '../server/db/schema/accommodations'
import {
  addAccommodationAddress,
  createAcademy,
  createAccommodation,
  createCity,
  createDepartment,
  createOwner,
  createUser,
} from './fixtures/factories'
import { squareBoundary } from './helpers/geo'
import './helpers/setup-integration'
import { caller, ownerCaller } from './helpers/test-caller'
import { getTestDb } from './helpers/test-db'

let cityHelperCounter = 0
async function createCityWithGeom(name: string, slug: string, postalCodes: string[], boundary: ReturnType<typeof squareBoundary>) {
  const suffix = ++cityHelperCounter
  const academy = await createAcademy({ name: `Académie MA ${name} ${suffix}` })
  const department = await createDepartment({ academyId: academy.id, name: `Dept MA ${name} ${suffix}`, code: String(50 + suffix) })
  return createCity({
    departmentId: department.id,
    name,
    slug: `${slug}-${suffix}`,
    postalCodes,
    boundary,
  })
}

beforeEach(async () => {
  await createUser({ id: 'test-owner-id', name: 'Test Owner', email: 'owner@test.com', role: 'owner' })
  await createUser({ id: 'test-admin-id', name: 'Test Admin', email: 'admin@test.com', role: 'admin' })
})

describe('multi-address: factory & DB', () => {
  it('createAccommodation creates a main address', async () => {
    const db = getTestDb()
    const acc = await createAccommodation({
      slug: 'factory-main-addr',
      address: '10 rue Test',
      postalCode: '75001',
      geom: { type: 'Point', coordinates: [2.35, 48.85] },
    })

    const addresses = await db.select().from(accommodationAddresses).where(eq(accommodationAddresses.accommodationId, acc.id))

    expect(addresses).toHaveLength(1)
    expect(addresses[0].isMain).toBe(true)
    expect(addresses[0].address).toBe('10 rue Test')
    expect(addresses[0].postalCode).toBe('75001')
  })

  it('addAccommodationAddress creates a secondary address', async () => {
    const db = getTestDb()
    const acc = await createAccommodation({
      slug: 'factory-secondary-addr',
      address: '1 rue Principale',
      postalCode: '75001',
      geom: { type: 'Point', coordinates: [2.35, 48.85] },
    })

    const city2 = await createCityWithGeom('Lyon', 'lyon', ['69001'], squareBoundary(4.83, 45.76))
    await addAccommodationAddress(acc.id, {
      address: '5 rue Secondaire',
      postalCode: '69001',
      cityId: city2.id,
      geom: { type: 'Point', coordinates: [4.83, 45.76] },
    })

    const addresses = await db.select().from(accommodationAddresses).where(eq(accommodationAddresses.accommodationId, acc.id))

    expect(addresses).toHaveLength(2)
    expect(addresses.filter((a) => a.isMain)).toHaveLength(1)
    expect(addresses.find((a) => !a.isMain)?.address).toBe('5 rue Secondaire')
  })
})

describe('multi-address: accommodations.getBySlug', () => {
  it('returns all addresses with main address as top-level fields', async () => {
    const paris = await createCityWithGeom('Paris', 'paris', ['75001'], squareBoundary(2.35, 48.85))
    const lyon = await createCityWithGeom('Lyon', 'lyon', ['69001'], squareBoundary(4.83, 45.76))

    const acc = await createAccommodation({
      slug: 'multi-addr-detail',
      name: 'Residence Multi',
      address: '10 rue de Paris',
      postalCode: '75001',
      cityId: paris.id,
      geom: { type: 'Point', coordinates: [2.35, 48.85] },
    })
    await addAccommodationAddress(acc.id, {
      address: '5 avenue de Lyon',
      postalCode: '69001',
      cityId: lyon.id,
      geom: { type: 'Point', coordinates: [4.83, 45.76] },
    })

    const result = await caller.accommodations.getBySlug({ slug: 'multi-addr-detail' })

    // Top-level fields come from the main address
    expect(result.address).toBe('10 rue de Paris')
    expect(result.postalCode).toBe('75001')
    expect(result.city).toContain('Paris')

    // All addresses are returned
    expect(result.addresses).toHaveLength(2)
    expect(result.addresses![0].isMain).toBe(true)
    expect(result.addresses![0].address).toBe('10 rue de Paris')
    expect(result.addresses![1].isMain).toBe(false)
    expect(result.addresses![1].address).toBe('5 avenue de Lyon')
  })
})

describe('multi-address: accommodations.list spatial search', () => {
  it('finds accommodation via secondary address in a different city', async () => {
    const paris = await createCityWithGeom('Paris', 'paris', ['75019'], squareBoundary(2.35, 48.85))
    const lyon = await createCityWithGeom('Lyon', 'lyon', ['69001'], squareBoundary(4.83, 45.76))

    const acc = await createAccommodation({
      slug: 'multi-city-search',
      name: 'Residence Bicephale',
      address: '11 avenue Paris',
      postalCode: '75019',
      cityId: paris.id,
      geom: { type: 'Point', coordinates: [2.35, 48.85] },
    })
    await addAccommodationAddress(acc.id, {
      address: '23 rue Lyon',
      postalCode: '69001',
      cityId: lyon.id,
      geom: { type: 'Point', coordinates: [4.83, 45.76] },
    })

    // Search in Paris - should find it
    const parisResults = await caller.accommodations.list({ cityId: paris.id })
    expect(parisResults.count).toBe(1)
    expect(parisResults.results[0].slug).toBe('multi-city-search')

    // Search in Lyon - should also find it via the secondary address
    const lyonResults = await caller.accommodations.list({ cityId: lyon.id })
    expect(lyonResults.count).toBe(1)
    expect(lyonResults.results[0].slug).toBe('multi-city-search')
  })

  it('shows contextual city badge based on search city', async () => {
    const paris = await createCityWithGeom('Paris', 'paris', ['75019'], squareBoundary(2.35, 48.85))
    const lyon = await createCityWithGeom('Lyon', 'lyon', ['69001'], squareBoundary(4.83, 45.76))

    const acc = await createAccommodation({
      slug: 'contextual-badge',
      name: 'Residence Badge',
      address: '1 rue de Paris',
      postalCode: '75019',
      cityId: paris.id,
      geom: { type: 'Point', coordinates: [2.35, 48.85] },
    })
    await addAccommodationAddress(acc.id, {
      address: '2 rue de Lyon',
      postalCode: '69001',
      cityId: lyon.id,
      geom: { type: 'Point', coordinates: [4.83, 45.76] },
    })

    // Search in Lyon -> city badge should show Lyon
    const lyonResults = await caller.accommodations.list({ cityId: lyon.id })
    const feature = lyonResults.results[0]
    expect(feature.city).toContain('Lyon')
    expect(feature.postalCode).toBe('69001')
  })

  it('deduplicates when both addresses match the same search', async () => {
    const paris = await createCityWithGeom('Paris', 'paris', ['75001'], squareBoundary(2.35, 48.85))

    const acc = await createAccommodation({
      slug: 'dedup-test',
      name: 'Residence Dedup',
      address: '1 rue A',
      postalCode: '75001',
      cityId: paris.id,
      geom: { type: 'Point', coordinates: [2.35, 48.85] },
    })
    // Second address also in Paris
    await addAccommodationAddress(acc.id, {
      address: '2 rue B',
      postalCode: '75001',
      cityId: paris.id,
      geom: { type: 'Point', coordinates: [2.36, 48.86] },
    })

    const results = await caller.accommodations.list({ cityId: paris.id })
    // Should appear only once, not twice
    expect(results.count).toBe(1)
    expect(results.results).toHaveLength(1)
  })

  it('finds accommodation via bbox covering secondary address', async () => {
    const paris = await createCityWithGeom('Paris', 'paris', ['75001'], squareBoundary(2.35, 48.85))
    const lyon = await createCityWithGeom('Lyon', 'lyon', ['69001'], squareBoundary(4.83, 45.76))

    const acc = await createAccommodation({
      slug: 'bbox-secondary',
      name: 'Residence BBox',
      address: '1 rue Paris',
      postalCode: '75001',
      cityId: paris.id,
      geom: { type: 'Point', coordinates: [2.35, 48.85] },
    })
    await addAccommodationAddress(acc.id, {
      address: '1 rue Lyon',
      postalCode: '69001',
      cityId: lyon.id,
      geom: { type: 'Point', coordinates: [4.83, 45.76] },
    })

    // BBox around Lyon only
    const results = await caller.accommodations.list({ bbox: '4.7,45.7,4.9,45.9' })
    expect(results.count).toBe(1)
    expect(results.results[0].slug).toBe('bbox-secondary')
  })
})

describe('multi-address: bailleur.create with multiple addresses', () => {
  it('creates a residence with multiple addresses', async () => {
    const db = getTestDb()
    await createCityWithGeom('Paris', 'paris', ['75001'], squareBoundary(2.35, 48.85))
    await createOwner({ name: 'Owner Multi Create', slug: 'owner-multi-create', userId: 'test-owner-id' })

    const result = await ownerCaller.bailleur.create({
      name: 'Residence Multi Create',
      addresses: [
        { address: '1 rue A', city: 'Paris', postalCode: '75001' },
        { address: '2 rue B', city: 'Paris', postalCode: '75001' },
      ],
      externalUrl: 'https://example.com',
      typologies: [
        {
          type: 't1',
          priceMin: 400,
          priceMax: 600,
          superficieMin: 15,
          superficieMax: 25,
          colocation: false,
          nbTotal: 10,
          nbAvailable: 5,
        },
      ],
    })

    expect(result.slug).toBeDefined()

    const [accommodation] = await db.select({ id: accommodations.id }).from(accommodations).where(eq(accommodations.slug, result.slug))
    const addresses = await db.select().from(accommodationAddresses).where(eq(accommodationAddresses.accommodationId, accommodation.id))

    expect(addresses).toHaveLength(2)
    expect(addresses.filter((a) => a.isMain)).toHaveLength(1)
    expect(addresses.find((a) => a.isMain)?.address).toBe('1 rue A')
    expect(addresses.find((a) => !a.isMain)?.address).toBe('2 rue B')
  })

  it('rejects creation with zero addresses', async () => {
    await expect(
      ownerCaller.bailleur.create({
        name: 'Residence No Addr',
        addresses: [],
        externalUrl: 'https://example.com',
        typologies: [
          {
            type: 't1',
            priceMin: 400,
            priceMax: 600,
            superficieMin: 15,
            superficieMax: 25,
            colocation: false,
            nbTotal: 10,
            nbAvailable: 5,
          },
        ],
      }),
    ).rejects.toThrow()
  })
})

describe('multi-address: bailleur.update addresses', () => {
  it('replaces all addresses on update', async () => {
    const db = getTestDb()
    const owner = await createOwner({ name: 'Owner Upd Addr', slug: 'owner-upd-addr', userId: 'test-owner-id' })
    const paris = await createCityWithGeom('Paris', 'paris', ['75001'], squareBoundary(2.35, 48.85))

    const acc = await createAccommodation({
      slug: 'update-addresses',
      name: 'Residence Update Addr',
      address: '1 old address',
      postalCode: '75001',
      cityId: paris.id,
      ownerId: owner.id,
      geom: { type: 'Point', coordinates: [2.35, 48.85] },
    })

    let addresses = await db.select().from(accommodationAddresses).where(eq(accommodationAddresses.accommodationId, acc.id))
    expect(addresses).toHaveLength(1)

    await ownerCaller.bailleur.update({
      slug: 'update-addresses',
      addresses: [
        { address: '10 new main', city: 'Paris', postalCode: '75001' },
        { address: '20 new secondary', city: 'Paris', postalCode: '75001' },
      ],
    })

    addresses = await db.select().from(accommodationAddresses).where(eq(accommodationAddresses.accommodationId, acc.id))

    expect(addresses).toHaveLength(2)
    expect(addresses.find((a) => a.isMain)?.address).toBe('10 new main')
    expect(addresses.find((a) => !a.isMain)?.address).toBe('20 new secondary')
  })

  it('can reduce to single address', async () => {
    const db = getTestDb()
    const owner = await createOwner({ name: 'Owner Reduce', slug: 'owner-reduce', userId: 'test-owner-id' })
    const paris = await createCityWithGeom('Paris', 'paris', ['75001'], squareBoundary(2.35, 48.85))
    const lyon = await createCityWithGeom('Lyon', 'lyon', ['69001'], squareBoundary(4.83, 45.76))

    const acc = await createAccommodation({
      slug: 'reduce-addresses',
      name: 'Residence Reduce',
      address: '1 rue Paris',
      postalCode: '75001',
      cityId: paris.id,
      ownerId: owner.id,
      geom: { type: 'Point', coordinates: [2.35, 48.85] },
    })
    await addAccommodationAddress(acc.id, {
      address: '2 rue Lyon',
      postalCode: '69001',
      cityId: lyon.id,
      geom: { type: 'Point', coordinates: [4.83, 45.76] },
    })

    await ownerCaller.bailleur.update({
      slug: 'reduce-addresses',
      addresses: [{ address: '99 only address', city: 'Paris', postalCode: '75001' }],
    })

    const addresses = await db.select().from(accommodationAddresses).where(eq(accommodationAddresses.accommodationId, acc.id))

    expect(addresses).toHaveLength(1)
    expect(addresses[0].isMain).toBe(true)
    expect(addresses[0].address).toBe('99 only address')
  })

  it('keeps the coordinates of an unchanged address when the form is saved', async () => {
    const db = getTestDb()
    const owner = await createOwner({ name: 'Owner Keep Geom', slug: 'owner-keep-geom', userId: 'test-owner-id' })
    const paris = await createCityWithGeom('Paris', 'paris', ['75001'], squareBoundary(2.35, 48.85))
    const acc = await createAccommodation({
      slug: 'keep-geom',
      name: 'Residence Keep Geom',
      address: '1 rue gardée',
      postalCode: '75001',
      cityId: paris.id,
      ownerId: owner.id,
      geom: { type: 'Point', coordinates: [2.35, 48.85] },
    })

    // Le géocodeur des tests ne renvoie rien : seule la réutilisation des coordonnées les préserve.
    await ownerCaller.bailleur.update({
      slug: 'keep-geom',
      published: false,
      addresses: [{ address: '1 rue gardée', city: 'Paris', postalCode: '75001' }],
    })

    const [address] = await db
      .select({ lng: sql<number | null>`ST_X(${accommodationAddresses.geom})`, cityId: accommodationAddresses.cityId })
      .from(accommodationAddresses)
      .where(eq(accommodationAddresses.accommodationId, acc.id))
    expect(address!.lng).toBeCloseTo(2.35)
    expect(address!.cityId).toBe(paris.id)
  })

  it('applies a commune change within a postal code shared by several communes', async () => {
    const db = getTestDb()
    const owner = await createOwner({ name: 'Owner Shared CP', slug: 'owner-shared-cp', userId: 'test-owner-id' })
    const orsay = await createCityWithGeom('Orsay', 'orsay', ['91400'], squareBoundary(2.18, 48.7))
    const saclay = await createCityWithGeom('Saclay', 'saclay', ['91400'], squareBoundary(2.17, 48.73))
    const acc = await createAccommodation({
      slug: 'shared-cp',
      name: 'Residence Shared CP',
      address: '1 rue du Plateau',
      postalCode: '91400',
      cityId: orsay.id,
      ownerId: owner.id,
      geom: { type: 'Point', coordinates: [2.18, 48.7] },
    })

    await ownerCaller.bailleur.update({
      slug: 'shared-cp',
      addresses: [{ address: '1 rue du Plateau', city: 'Saclay', postalCode: '91400' }],
    })

    const [address] = await db
      .select({ lng: sql<number | null>`ST_X(${accommodationAddresses.geom})`, cityId: accommodationAddresses.cityId })
      .from(accommodationAddresses)
      .where(eq(accommodationAddresses.accommodationId, acc.id))
    expect(address!.cityId).toBe(saclay.id)
    // Le géocodeur des tests ne renvoie rien : le point d'Orsay ne doit pas être recopié sous Saclay.
    expect(address!.lng).toBeNull()
  })

  it('does not touch addresses when addresses field is omitted', async () => {
    const db = getTestDb()
    const owner = await createOwner({ name: 'Owner NoTouch', slug: 'owner-notouch', userId: 'test-owner-id' })

    const acc = await createAccommodation({
      slug: 'notouch-addresses',
      name: 'Residence NoTouch',
      address: 'original address',
      postalCode: '75001',
      ownerId: owner.id,
      geom: { type: 'Point', coordinates: [2.35, 48.85] },
    })

    // Update only name, no addresses field
    await ownerCaller.bailleur.update({
      slug: 'notouch-addresses',
      name: 'New Name',
    })

    const addresses = await db.select().from(accommodationAddresses).where(eq(accommodationAddresses.accommodationId, acc.id))

    expect(addresses).toHaveLength(1)
    expect(addresses[0].address).toBe('original address')
  })
})
