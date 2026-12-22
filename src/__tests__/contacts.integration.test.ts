import { and, eq, isNull, sql } from 'drizzle-orm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { EContactSource } from '~/enums/contact-source'
import { EContactStatus } from '~/enums/contact-status'
import { EOwnerContactMode } from '~/enums/owner-contact-mode'
import { EStudyYear } from '~/enums/study-year'
import { createClaimToken, verifyClaimToken } from '~/server/contacts/claim-token'
import { getClaimedContactRequest } from '~/server/contacts/claimed-request'
import { linkGuestContactRequests } from '~/server/contacts/link-guest-requests'
import { purgeContactRequests } from '~/server/contacts/purge'
import { accommodations, activityLog, contactRequests, owners, user } from '~/server/db/schema'
import { typologyDraft } from '../server/lib/typologies'
import { createAccommodation, createOwner, createUser } from './fixtures/factories'
import './helpers/setup-integration'
import { authenticatedCaller, caller, guestCallerWithIp, ownerCaller } from './helpers/test-caller'
import { getTestDb } from './helpers/test-db'

const sendConfirmationEmail = vi.fn().mockResolvedValue(undefined)
vi.mock('~/server/services/brevo', async () => {
  const actual = await vi.importActual<typeof import('~/server/services/brevo')>('~/server/services/brevo')
  return { ...actual, sendContactRequestConfirmationEmail: (...args: unknown[]) => sendConfirmationEmail(...args) }
})

const notifyNotRetained = vi.fn().mockResolvedValue(undefined)
vi.mock('~/server/bailleur/application-notifications', async () => {
  const actual = await vi.importActual<typeof import('~/server/bailleur/application-notifications')>(
    '~/server/bailleur/application-notifications',
  )
  return { ...actual, notifyContactRequestNotRetained: (...args: unknown[]) => notifyNotRetained(...args) }
})

const contactInput = {
  firstname: 'Toto',
  lastname: 'Tutu',
  email: 'tototutu@tete.com',
  phone: '0102030405',
  birthdate: '2003-04-15',
  scholarshipStatus: 'yes',
  isWorkStudy: false,
  studyInstitution: 'Université de Lille',
  studyYear: EStudyYear.BAC_2,
} as const

/** Simule le clic sur le lien de double opt-in. */
const confirmContactRequest = (id: string) =>
  getTestDb().update(contactRequests).set({ confirmedAt: new Date() }).where(eq(contactRequests.id, id))

/** Fait vieillir une demande pour franchir une fenêtre de rétention sans attendre. */
const ageContactRequest = (id: string, days: number) =>
  getTestDb()
    .update(contactRequests)
    .set({ createdAt: sql`now() - ${`${days} days`}::interval` })
    .where(eq(contactRequests.id, id))

beforeEach(async () => {
  sendConfirmationEmail.mockClear()
  notifyNotRetained.mockClear()
  await createUser({ id: 'test-user-id', name: 'Test User', email: 'test@test.com', role: 'user' })
  await createUser({ id: 'test-owner-id', name: 'Test Owner', email: 'owner@test.com', role: 'owner' })
})

describe('contacts.create', () => {
  it('creates a guest contact request without user id', async () => {
    const owner = await createOwner({ name: 'Owner Guest Contacts', slug: 'owner-guest-contacts', contactMode: EOwnerContactMode.CONTACTS })
    await createAccommodation({ slug: 'res-guest-contact', ownerId: owner!.id }, [typologyDraft('t1', { nbAvailable: 1 })])

    const result = await caller.contacts.create({ accommodationSlug: 'res-guest-contact', ...contactInput })

    expect(result).not.toBeNull()
    expect(result!.userId).toBeNull()
    expect(result!.email).toBe(contactInput.email)
    // Un visiteur sans compte n'a que le formulaire pour porter ces informations.
    expect(result!.birthdate).toBe(contactInput.birthdate)
    expect(result!.scholarshipStatus).toBe(contactInput.scholarshipStatus)
    expect(result!.isWorkStudy).toBe(false)
    expect(result!.studyInstitution).toBe('Université de Lille')
    expect(result!.studyYear).toBe('bac_2')
    expect(result).not.toHaveProperty('ipHash')
  })

  it('rejects a request without study year', async () => {
    const owner = await createOwner({ name: 'Owner No Year', slug: 'owner-no-year', contactMode: EOwnerContactMode.CONTACTS })
    await createAccommodation({ slug: 'res-no-year', ownerId: owner!.id }, [typologyDraft('t1', { nbAvailable: 1 })])
    const { studyYear: _studyYear, ...withoutYear } = contactInput

    // @ts-expect-error studyYear est requis
    await expect(caller.contacts.create({ accommodationSlug: 'res-no-year', ...withoutYear })).rejects.toThrow()
  })

  it('writes the study fields back to the student profile', async () => {
    const owner = await createOwner({ name: 'Owner Writeback', slug: 'owner-writeback', contactMode: EOwnerContactMode.CONTACTS })
    await createAccommodation({ slug: 'res-writeback', ownerId: owner!.id }, [typologyDraft('t1', { nbAvailable: 1 })])

    await authenticatedCaller.contacts.create({
      accommodationSlug: 'res-writeback',
      ...contactInput,
      isWorkStudy: true,
      studyYear: EStudyYear.BAC_3,
    })

    const profile = await getTestDb().query.user.findFirst({ where: eq(user.id, 'test-user-id') })
    expect(profile).toMatchObject({ isWorkStudy: true, studyInstitution: 'Université de Lille', studyYear: EStudyYear.BAC_3 })
  })

  it('keeps the profile study values the student already has', async () => {
    const owner = await createOwner({ name: 'Owner Keep', slug: 'owner-keep', contactMode: EOwnerContactMode.CONTACTS })
    await createAccommodation({ slug: 'res-keep', ownerId: owner!.id }, [typologyDraft('t1', { nbAvailable: 1 })])
    await getTestDb()
      .update(user)
      .set({ isWorkStudy: true, studyInstitution: 'IUT de Lyon', studyYear: EStudyYear.BAC_4 })
      .where(eq(user.id, 'test-user-id'))

    await authenticatedCaller.contacts.create({ accommodationSlug: 'res-keep', ...contactInput })

    const profile = await getTestDb().query.user.findFirst({ where: eq(user.id, 'test-user-id') })
    expect(profile).toMatchObject({ isWorkStudy: true, studyInstitution: 'IUT de Lyon', studyYear: EStudyYear.BAC_4 })
  })

  it('rejects an unpublished accommodation as if it did not exist', async () => {
    const owner = await createOwner({ name: 'Owner Hidden', slug: 'owner-hidden', contactMode: EOwnerContactMode.CONTACTS })
    await createAccommodation({ slug: 'res-hidden', ownerId: owner!.id, published: false }, [typologyDraft('t1', { nbAvailable: 1 })])

    await expect(caller.contacts.create({ accommodationSlug: 'res-hidden', ...contactInput })).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('creates a contact request when the accommodation has availability', async () => {
    const owner = await createOwner({
      name: 'Owner Contacts Available',
      slug: 'owner-contacts-available',
      contactMode: EOwnerContactMode.CONTACTS,
    })
    await createAccommodation({ slug: 'res-contact-available', ownerId: owner!.id }, [typologyDraft('t1', { nbAvailable: 1 })])

    const result = await authenticatedCaller.contacts.create({ accommodationSlug: 'res-contact-available', ...contactInput })

    expect(result).not.toBeNull()
    expect(result!.userId).toBe('test-user-id')
    // Aucun jeton de rattachement : la demande est déjà liée au compte.
    expect(result!.claimToken).toBeNull()
  })

  it('uses the verified account email instead of a client-supplied address', async () => {
    const owner = await createOwner({ name: 'Owner Verified Email', slug: 'owner-verified-email', contactMode: EOwnerContactMode.CONTACTS })
    await createAccommodation({ slug: 'res-verified-email', ownerId: owner!.id }, [typologyDraft('t1', { nbAvailable: 1 })])

    const result = await authenticatedCaller.contacts.create({
      accommodationSlug: 'res-verified-email',
      ...contactInput,
      email: 'victim@example.com',
    })

    expect(result!.email).toBe('test@test.com')
    expect(result!.confirmedAt).not.toBeNull()
  })
})

describe('contacts.create — âge maximum', () => {
  const yearsAgo = (years: number, days = 0) => {
    const date = new Date()
    date.setFullYear(date.getFullYear() - years)
    date.setDate(date.getDate() - days)
    return date.toISOString().slice(0, 10)
  }

  const setup = async (rejectsOverMaxAge: boolean) => {
    const owner = await createOwner({ name: 'Owner FJT', slug: 'owner-fjt', contactMode: EOwnerContactMode.CONTACTS })
    await createAccommodation({ slug: 'res-fjt', ownerId: owner!.id, rejectsOverMaxAge }, [typologyDraft('t1', { nbAvailable: 1 })])
  }

  it('refuse un candidat de 31 ans quand la résidence a activé le refus, sans rien enregistrer', async () => {
    await setup(true)
    await expect(caller.contacts.create({ accommodationSlug: 'res-fjt', ...contactInput, birthdate: yearsAgo(31) })).rejects.toThrow(
      /30 ans maximum/,
    )
    expect(await getTestDb().select().from(contactRequests)).toHaveLength(0)
  })

  it('accepte un candidat de 30 ans révolus', async () => {
    await setup(true)
    const result = await caller.contacts.create({ accommodationSlug: 'res-fjt', ...contactInput, birthdate: yearsAgo(30, 300) })
    expect(result).not.toBeNull()
  })

  it('accepte tout âge quand le refus n’est pas activé', async () => {
    await setup(false)
    const result = await caller.contacts.create({ accommodationSlug: 'res-fjt', ...contactInput, birthdate: yearsAgo(45) })
    expect(result).not.toBeNull()
  })
})

describe('contacts.create — rate limit', () => {
  it('rejects beyond 5 requests per hour from the same IP', async () => {
    const owner = await createOwner({ name: 'Owner Flood', slug: 'owner-flood', contactMode: EOwnerContactMode.CONTACTS })
    for (let i = 0; i < 6; i++) {
      await createAccommodation({ slug: `res-flood-${i}`, ownerId: owner!.id }, [typologyDraft('t1', { nbAvailable: 1 })])
    }
    const flooder = guestCallerWithIp('203.0.113.42')

    for (let i = 0; i < 5; i++) {
      await flooder.contacts.create({ accommodationSlug: `res-flood-${i}`, ...contactInput, email: `spam${i}@test.com` })
    }

    await expect(flooder.contacts.create({ accommodationSlug: 'res-flood-5', ...contactInput, email: 'spam5@test.com' })).rejects.toThrow(
      /trop de demandes/,
    )
    // La limite est par IP : une autre source n'est pas affectée.
    await expect(
      guestCallerWithIp('198.51.100.7').contacts.create({ accommodationSlug: 'res-flood-5', ...contactInput, email: 'other@test.com' }),
    ).resolves.not.toBeNull()
  })
})

describe('jeton de rattachement', () => {
  it('prefills the sign-up form from the guest request', async () => {
    const owner = await createOwner({ name: 'Owner Claim', slug: 'owner-claim', contactMode: EOwnerContactMode.CONTACTS })
    await createAccommodation({ slug: 'res-claim', ownerId: owner!.id }, [typologyDraft('t1', { nbAvailable: 1 })])

    const request = await caller.contacts.create({ accommodationSlug: 'res-claim', ...contactInput })

    expect(request!.claimToken).toBeTruthy()
    expect(verifyClaimToken(request!.claimToken!)).toBe(request!.id)
    await expect(getClaimedContactRequest(request!.claimToken!)).resolves.toMatchObject({
      firstname: contactInput.firstname,
      email: contactInput.email,
      phone: contactInput.phone,
      birthdate: contactInput.birthdate,
      scholarshipStatus: contactInput.scholarshipStatus,
    })
  })

  it('rejects a forged or tampered token', async () => {
    await expect(getClaimedContactRequest('nimporte.quoi')).resolves.toBeNull()
    await expect(getClaimedContactRequest(undefined)).resolves.toBeNull()
  })
})

describe('candidature et favoris', () => {
  it('adds the accommodation to favorites and reports the application on the favorites list', async () => {
    const owner = await createOwner({ name: 'Owner Fav', slug: 'owner-fav', contactMode: EOwnerContactMode.CONTACTS })
    await createAccommodation({ slug: 'res-fav', ownerId: owner!.id }, [typologyDraft('t1', { nbAvailable: 1 })])

    await authenticatedCaller.contacts.create({ accommodationSlug: 'res-fav', ...contactInput })

    const favorites = await authenticatedCaller.favorites.list()
    expect(favorites).toHaveLength(1)
    expect(favorites[0]!.accommodation.slug).toBe('res-fav')
    expect(favorites[0]!.application).toBe('contact')
  })

  it('reports no application on a favorite the student did not apply to', async () => {
    const owner = await createOwner({ name: 'Owner Plain', slug: 'owner-plain', contactMode: EOwnerContactMode.CONTACTS })
    await createAccommodation({ slug: 'res-plain', ownerId: owner!.id }, [typologyDraft('t1', { nbAvailable: 1 })])

    await authenticatedCaller.favorites.add({ accommodationSlug: 'res-plain' })

    const favorites = await authenticatedCaller.favorites.list()
    expect(favorites[0]!.application).toBeNull()
    expect(favorites[0]!.isFavorite).toBe(true)
  })

  it('keeps the accommodation listed with an empty heart once the favorite is removed', async () => {
    const owner = await createOwner({ name: 'Owner Unfav', slug: 'owner-unfav', contactMode: EOwnerContactMode.CONTACTS })
    await createAccommodation({ slug: 'res-unfav', ownerId: owner!.id }, [typologyDraft('t1', { nbAvailable: 1 })])
    await authenticatedCaller.contacts.create({ accommodationSlug: 'res-unfav', ...contactInput })

    await authenticatedCaller.favorites.remove({ slug: 'res-unfav' })

    const favorites = await authenticatedCaller.favorites.list()
    expect(favorites).toHaveLength(1)
    expect(favorites[0]!.accommodation.slug).toBe('res-unfav')
    // La candidature maintient la résidence dans la liste, mais ce n'est plus un favori.
    expect(favorites[0]!.isFavorite).toBe(false)
    expect(favorites[0]!.application).toBe('contact')
  })

  it('favorites the accommodation when a guest request is linked to the account', async () => {
    const owner = await createOwner({ name: 'Owner Late', slug: 'owner-late', contactMode: EOwnerContactMode.CONTACTS })
    await createAccommodation({ slug: 'res-late', ownerId: owner!.id }, [typologyDraft('t1', { nbAvailable: 1 })])
    const guest = await caller.contacts.create({ accommodationSlug: 'res-late', ...contactInput })
    await confirmContactRequest(guest!.id)

    await linkGuestContactRequests('test-user-id', contactInput.email)

    const favorites = await authenticatedCaller.favorites.list()
    expect(favorites).toHaveLength(1)
    expect(favorites[0]!.accommodation.slug).toBe('res-late')
    expect(favorites[0]!.application).toBe('contact')
  })
})

describe('double opt-in', () => {
  const setup = async (slug: string) => {
    const owner = await createOwner({ name: `Owner ${slug}`, slug: `owner-${slug}`, contactMode: EOwnerContactMode.CONTACTS })
    await createAccommodation({ slug, ownerId: owner!.id }, [typologyDraft('t1', { nbAvailable: 1 })])
  }

  it('leaves a guest request unconfirmed and sends the confirmation email', async () => {
    await setup('res-optin')

    const request = await caller.contacts.create({ accommodationSlug: 'res-optin', ...contactInput })

    expect(request!.confirmedAt).toBeNull()
    expect(sendConfirmationEmail).toHaveBeenCalledOnce()
    expect(sendConfirmationEmail.mock.calls[0]![0]).toBe(contactInput.email)
  })

  it('confirms a logged-in student request outright, without an email', async () => {
    await setup('res-optin-auth')

    const request = await authenticatedCaller.contacts.create({ accommodationSlug: 'res-optin-auth', ...contactInput })

    expect(request!.confirmedAt).not.toBeNull()
    expect(sendConfirmationEmail).not.toHaveBeenCalled()
  })

  it('rolls the request back when the confirmation email cannot be sent', async () => {
    await setup('res-optin-fail')
    sendConfirmationEmail.mockRejectedValueOnce(new Error('brevo down'))

    await expect(caller.contacts.create({ accommodationSlug: 'res-optin-fail', ...contactInput })).rejects.toThrow(/confirmation/)

    // Sans rollback, l'index unique (résidence, e-mail) bloquerait toute nouvelle tentative.
    const retry = await caller.contacts.create({ accommodationSlug: 'res-optin-fail', ...contactInput })
    expect(retry).not.toBeNull()
  })

  it('refuses a claim token where a confirm token is expected', async () => {
    await setup('res-optin-purpose')
    const request = await caller.contacts.create({ accommodationSlug: 'res-optin-purpose', ...contactInput })

    expect(verifyClaimToken(createClaimToken(request!.id, 'claim'), 'confirm')).toBeNull()
    expect(verifyClaimToken(createClaimToken(request!.id, 'confirm'), 'confirm')).toBe(request!.id)
  })
})

describe('rétention côté gestionnaire', () => {
  const setupOwnedResidence = async (slug: string) => {
    const owner = await createOwner({
      name: `Owner ${slug}`,
      slug: `owner-${slug}`,
      userId: 'test-owner-id',
      contactMode: EOwnerContactMode.CONTACTS,
    })
    await createAccommodation({ slug, ownerId: owner!.id }, [typologyDraft('t1', { nbAvailable: 1 })])
  }

  it('shows a recent confirmed request on the board, its counter and its detail', async () => {
    await setupOwnedResidence('res-ret-recent')
    const request = await authenticatedCaller.contacts.create({ accommodationSlug: 'res-ret-recent', ...contactInput })

    const board = await ownerCaller.bailleur.listContactsByResidence({ slug: 'res-ret-recent' })
    expect(board.items).toHaveLength(1)

    const residences = await ownerCaller.bailleur.listResidencesWithContactCounts({})
    expect(residences.residences.find((r) => r.slug === 'res-ret-recent')?.aRappelerCount).toBe(1)

    await expect(ownerCaller.bailleur.getContact({ id: request!.id })).resolves.toBeDefined()
  })

  it('keeps an unpublished residence reachable while it holds a visible request, and drops one that holds none', async () => {
    await setupOwnedResidence('res-unpub-pending')
    await authenticatedCaller.contacts.create({ accommodationSlug: 'res-unpub-pending', ...contactInput })

    await ownerCaller.bailleur.update({ slug: 'res-unpub-pending', published: false })
    const closed = await getTestDb().query.accommodations.findFirst({ where: eq(accommodations.slug, 'res-unpub-pending') })
    expect(closed?.acceptsApplications).toBe(true)

    const residences = await ownerCaller.bailleur.listResidencesWithContactCounts({})
    expect(residences.residences.find((r) => r.slug === 'res-unpub-pending')?.aRappelerCount).toBe(1)
    const board = await ownerCaller.bailleur.listContactsByResidence({ slug: 'res-unpub-pending' })
    expect(board.items).toHaveLength(1)
    expect(board.residence.reception).toBe('unpublished')

    const list = await ownerCaller.bailleur.list({ page: 1 })
    expect(list.results.find((r) => r.slug === 'res-unpub-pending')?.hasVisibleContacts).toBe(true)
  })

  it('does not list a residence closed to applications that holds no visible request', async () => {
    await setupOwnedResidence('res-closed-empty')
    await getTestDb().update(accommodations).set({ acceptsApplications: false }).where(eq(accommodations.slug, 'res-closed-empty'))

    const residences = await ownerCaller.bailleur.listResidencesWithContactCounts({})
    expect(residences.residences.find((r) => r.slug === 'res-closed-empty')).toBeUndefined()
    const list = await ownerCaller.bailleur.list({ page: 1 })
    expect(list.results.find((r) => r.slug === 'res-closed-empty')?.hasVisibleContacts).toBe(false)
  })

  it('carries the student info of a guest request through to the manager', async () => {
    await setupOwnedResidence('res-info-guest')
    const request = await caller.contacts.create({ accommodationSlug: 'res-info-guest', ...contactInput })
    await getTestDb().update(contactRequests).set({ confirmedAt: new Date() }).where(eq(contactRequests.id, request!.id))

    // Sans compte rattaché, ces informations ne peuvent venir que de la demande elle-même.
    const detail = await ownerCaller.bailleur.getContact({ id: request!.id })
    expect(detail.studentBirthdate).toBe(contactInput.birthdate)
    expect(detail.scholarshipStatus).toBe(contactInput.scholarshipStatus)

    const board = await ownerCaller.bailleur.listContactsByResidence({ slug: 'res-info-guest' })
    expect(board.items[0]!.scholarshipStatus).toBe(contactInput.scholarshipStatus)
    expect(board.items[0]!.studentBirthdate).toBe(contactInput.birthdate)
  })

  it('exposes the study fields of a request, falling back on the linked profile', async () => {
    await setupOwnedResidence('res-study')
    const own = await caller.contacts.create({ accommodationSlug: 'res-study', ...contactInput })
    await confirmContactRequest(own!.id)

    const detail = await ownerCaller.bailleur.getContact({ id: own!.id })
    expect(detail.isWorkStudy).toBe(false)
    expect(detail.studyInstitution).toBe(contactInput.studyInstitution)
    expect(detail.studyYear).toBe(EStudyYear.BAC_2)

    const bare = await authenticatedCaller.contacts.create({ accommodationSlug: 'res-study', ...contactInput })
    await getTestDb()
      .update(user)
      .set({ isWorkStudy: true, studyInstitution: 'IUT de Lyon', studyYear: EStudyYear.BAC_4 })
      .where(eq(user.id, 'test-user-id'))
    await getTestDb()
      .update(contactRequests)
      .set({ isWorkStudy: null, studyInstitution: null, studyYear: null })
      .where(eq(contactRequests.id, bare!.id))

    const fallback = await ownerCaller.bailleur.getContact({ id: bare!.id })
    expect(fallback.isWorkStudy).toBe(true)
    expect(fallback.studyInstitution).toBe('IUT de Lyon')
    expect(fallback.studyYear).toBe(EStudyYear.BAC_4)

    const board = await ownerCaller.bailleur.listContactsByResidence({ slug: 'res-study' })
    const item = board.items.find((i) => i.id === bare!.id)
    expect(item?.isWorkStudy).toBe(true)
    expect(item?.studyYear).toBe(EStudyYear.BAC_4)
  })

  it('hides a request past 30 days everywhere, including by direct URL', async () => {
    await setupOwnedResidence('res-ret-old')
    const request = await authenticatedCaller.contacts.create({ accommodationSlug: 'res-ret-old', ...contactInput })
    await ageContactRequest(request!.id, 31)

    const board = await ownerCaller.bailleur.listContactsByResidence({ slug: 'res-ret-old' })
    expect(board.items).toHaveLength(0)

    const residences = await ownerCaller.bailleur.listResidencesWithContactCounts({})
    expect(residences.residences.find((r) => r.slug === 'res-ret-old')?.aRappelerCount).toBe(0)

    await expect(ownerCaller.bailleur.getContact({ id: request!.id })).rejects.toThrow(/not found/i)
  })

  it('refuses to mutate a request it refuses to show', async () => {
    await setupOwnedResidence('res-ret-mutate')
    const request = await authenticatedCaller.contacts.create({ accommodationSlug: 'res-ret-mutate', ...contactInput })
    await ageContactRequest(request!.id, 31)

    // Lecture et écriture appliquent la même fenêtre de rétention.
    await expect(
      ownerCaller.bailleur.updateContactStatus({ id: request!.id, status: EContactStatus.CONTACTE, source: EContactSource.CONTACT }),
    ).rejects.toThrow(/not found/i)
  })

  it('journalise la modération sans donnée personnelle de l’étudiant', async () => {
    await setupOwnedResidence('res-moderation-log')
    const request = await authenticatedCaller.contacts.create({ accommodationSlug: 'res-moderation-log', ...contactInput })

    await ownerCaller.bailleur.updateContactStatus({ id: request!.id, status: EContactStatus.CONTACTE, source: EContactSource.CONTACT })
    await ownerCaller.bailleur.updateContactStatus({ id: request!.id, status: EContactStatus.CONTACTE, source: EContactSource.CONTACT })

    const logs = await getTestDb().select().from(activityLog).where(eq(activityLog.action, 'contact.status_updated'))
    expect(logs).toHaveLength(1)
    expect(logs[0]).toMatchObject({
      userId: 'test-owner-id',
      entityType: 'contact_request',
      entityId: request!.id,
      metadata: { slug: 'res-moderation-log', diff: { contactStatus: { old: EContactStatus.A_CONTACTER, new: EContactStatus.CONTACTE } } },
    })
    expect(JSON.stringify(logs[0])).not.toMatch(new RegExp(`${contactInput.email}|${contactInput.lastname}|${contactInput.phone}`))
  })

  describe('contactedAt', () => {
    const move = (id: string, status: EContactStatus) =>
      ownerCaller.bailleur.updateContactStatus({ id, status, source: EContactSource.CONTACT })
    const contactedAtOf = async (id: string) =>
      (await getTestDb().select({ at: contactRequests.contactedAt }).from(contactRequests).where(eq(contactRequests.id, id)))[0]!.at

    it('is set on the first move to contacte and kept afterwards', async () => {
      await setupOwnedResidence('res-contacted-at')
      const request = await authenticatedCaller.contacts.create({ accommodationSlug: 'res-contacted-at', ...contactInput })
      expect(await contactedAtOf(request!.id)).toBeNull()

      await move(request!.id, EContactStatus.CONTACTE)
      const first = await contactedAtOf(request!.id)
      expect(first).toBeInstanceOf(Date)

      await move(request!.id, EContactStatus.LOGEMENT_ATTRIBUE)
      expect(await contactedAtOf(request!.id)).toEqual(first)
      expect(notifyNotRetained).not.toHaveBeenCalled()

      await move(request!.id, EContactStatus.NON_RETENU)
      expect(await contactedAtOf(request!.id)).toEqual(first)
      expect(notifyNotRetained).toHaveBeenCalledTimes(1)
    })

    it('is set when going straight to logement_attribue', async () => {
      await setupOwnedResidence('res-contacted-at-direct')
      const request = await authenticatedCaller.contacts.create({ accommodationSlug: 'res-contacted-at-direct', ...contactInput })

      await move(request!.id, EContactStatus.LOGEMENT_ATTRIBUE)
      expect(await contactedAtOf(request!.id)).toBeInstanceOf(Date)
    })

    it('stays null when refused without prior contact', async () => {
      await setupOwnedResidence('res-contacted-at-refused')
      const request = await authenticatedCaller.contacts.create({ accommodationSlug: 'res-contacted-at-refused', ...contactInput })

      await move(request!.id, EContactStatus.NON_RETENU)
      expect(await contactedAtOf(request!.id)).toBeNull()
    })
  })

  it('ne renvoie pas au gestionnaire la réponse de l’étudiant à l’enquête d’attribution', async () => {
    await setupOwnedResidence('res-outcome-answer-private')
    const request = await authenticatedCaller.contacts.create({ accommodationSlug: 'res-outcome-answer-private', ...contactInput })
    await getTestDb()
      .update(contactRequests)
      .set({ outcomeSurveySentAt: new Date(), studentHousingObtained: true, studentAnsweredAt: new Date() })
      .where(eq(contactRequests.id, request!.id))

    const updated = await ownerCaller.bailleur.updateContactStatus({
      id: request!.id,
      status: EContactStatus.CONTACTE,
      source: EContactSource.CONTACT,
    })

    expect(updated).toEqual({ id: request!.id, status: EContactStatus.CONTACTE })
  })

  it('refuses to mutate an unconfirmed guest request', async () => {
    await setupOwnedResidence('res-ret-mutate-optin')
    const request = await caller.contacts.create({ accommodationSlug: 'res-ret-mutate-optin', ...contactInput })

    await expect(
      ownerCaller.bailleur.updateContactStatus({ id: request!.id, status: EContactStatus.CONTACTE, source: EContactSource.CONTACT }),
    ).rejects.toThrow(/not found/i)
  })

  it('hides a guest request until the double opt-in is confirmed', async () => {
    await setupOwnedResidence('res-ret-optin')
    const request = await caller.contacts.create({ accommodationSlug: 'res-ret-optin', ...contactInput })

    const before = await ownerCaller.bailleur.listContactsByResidence({ slug: 'res-ret-optin' })
    expect(before.items).toHaveLength(0)
    await expect(ownerCaller.bailleur.getContact({ id: request!.id })).rejects.toThrow(/not found/i)

    await getTestDb().update(contactRequests).set({ confirmedAt: new Date() }).where(eq(contactRequests.id, request!.id))

    const after = await ownerCaller.bailleur.listContactsByResidence({ slug: 'res-ret-optin' })
    expect(after.items).toHaveLength(1)
  })
})

describe('purgeContactRequests', () => {
  const createGuestRequest = async (slug: string) => {
    const owner = await createOwner({ name: `Owner ${slug}`, slug: `owner-${slug}`, contactMode: EOwnerContactMode.CONTACTS })
    await createAccommodation({ slug, ownerId: owner!.id }, [typologyDraft('t1', { nbAvailable: 1 })])
    return caller.contacts.create({ accommodationSlug: slug, ...contactInput })
  }

  const reload = async (id: string) => {
    const [row] = await getTestDb().select().from(contactRequests).where(eq(contactRequests.id, id))
    return row
  }

  it('deletes guest requests never confirmed after 7 days', async () => {
    const request = await createGuestRequest('res-purge-unconfirmed')
    await ageContactRequest(request!.id, 8)

    const result = await purgeContactRequests()

    expect(result.deleted).toBe(1)
    expect(await reload(request!.id)).toBeUndefined()
  })

  it('keeps a recent unconfirmed request', async () => {
    const request = await createGuestRequest('res-purge-recent')

    const result = await purgeContactRequests()

    expect(result.deleted).toBe(0)
    expect(await reload(request!.id)).toBeDefined()
  })

  it('anonymises requests past 30 days while keeping the row and its history', async () => {
    const owner = await createOwner({ name: 'Owner Old', slug: 'owner-purge-old', contactMode: EOwnerContactMode.CONTACTS })
    const accommodation = await createAccommodation({ slug: 'res-purge-old', ownerId: owner!.id }, [
      typologyDraft('t1', { nbAvailable: 1 }),
    ])
    const request = await authenticatedCaller.contacts.create({ accommodationSlug: 'res-purge-old', ...contactInput })
    await getTestDb()
      .update(contactRequests)
      .set({ isWorkStudy: true, studyInstitution: 'Université de Lille', studyYear: EStudyYear.BAC_3 })
      .where(eq(contactRequests.id, request!.id))
    await ageContactRequest(request!.id, 31)

    const result = await purgeContactRequests()

    expect(result.anonymized).toBe(1)
    const row = await reload(request!.id)
    expect(row!.isWorkStudy).toBeNull()
    expect(row!.studyInstitution).toBeNull()
    expect(row!.studyYear).toBeNull()
    expect(row!.email).toBeNull()
    expect(row!.firstname).toBeNull()
    expect(row!.phone).toBeNull()
    expect(row!.birthdate).toBeNull()
    expect(row!.scholarshipStatus).toBeNull()
    expect(row!.ipHash).toBeNull()
    expect(row!.anonymizedAt).not.toBeNull()
    // L'historique survit : qui, où, quand, avec quelle issue.
    expect(row!.userId).toBe('test-user-id')
    expect(row!.accommodationId).toBe(accommodation!.id)
    expect(row!.status).toBeTruthy()
  })

  it('is idempotent — a second run does not re-anonymise', async () => {
    const request = await authenticatedCallerRequest('res-purge-idem')
    await ageContactRequest(request!.id, 31)

    await purgeContactRequests()
    const second = await purgeContactRequests()

    expect(second.anonymized).toBe(0)
  })

  it('lets the student apply again on the same accommodation once anonymised', async () => {
    const request = await createGuestRequest('res-purge-reapply')
    // Confirmée, sinon la première passe la supprimerait au lieu de l'anonymiser.
    await getTestDb().update(contactRequests).set({ confirmedAt: new Date() }).where(eq(contactRequests.id, request!.id))
    await ageContactRequest(request!.id, 31)
    await purgeContactRequests()

    // L'index unique partiel porte sur lower(email) : à NULL, plus de collision.
    const retry = await caller.contacts.create({ accommodationSlug: 'res-purge-reapply', ...contactInput })
    expect(retry).not.toBeNull()
  })

  it('counts without mutating in dry-run', async () => {
    const request = await createGuestRequest('res-purge-dry')
    await ageContactRequest(request!.id, 8)

    const result = await purgeContactRequests({ dryRun: true })

    expect(result.deleted).toBe(1)
    expect(await reload(request!.id)).toBeDefined()
  })
})

const authenticatedCallerRequest = async (slug: string) => {
  const owner = await createOwner({ name: `Owner ${slug}`, slug: `owner-${slug}`, contactMode: EOwnerContactMode.CONTACTS })
  await createAccommodation({ slug, ownerId: owner!.id }, [typologyDraft('t1', { nbAvailable: 1 })])
  return authenticatedCaller.contacts.create({ accommodationSlug: slug, ...contactInput })
}

describe('linkGuestContactRequests', () => {
  it('links guest requests sharing the verified email, case-insensitively', async () => {
    const owner = await createOwner({ name: 'Owner Link', slug: 'owner-link', contactMode: EOwnerContactMode.CONTACTS })
    await createAccommodation({ slug: 'res-link', ownerId: owner!.id }, [typologyDraft('t1', { nbAvailable: 1 })])
    const guest = await caller.contacts.create({ accommodationSlug: 'res-link', ...contactInput })
    await confirmContactRequest(guest!.id)

    const linked = await linkGuestContactRequests('test-user-id', contactInput.email.toUpperCase())

    expect(linked).toBe(1)
    const [row] = await getTestDb().select().from(contactRequests).where(eq(contactRequests.id, guest!.id))
    expect(row!.userId).toBe('test-user-id')
  })

  it('leaves other students guest requests untouched', async () => {
    const owner = await createOwner({ name: 'Owner Other', slug: 'owner-other', contactMode: EOwnerContactMode.CONTACTS })
    await createAccommodation({ slug: 'res-other', ownerId: owner!.id }, [typologyDraft('t1', { nbAvailable: 1 })])
    const guest = await caller.contacts.create({ accommodationSlug: 'res-other', ...contactInput })
    await confirmContactRequest(guest!.id)

    const linked = await linkGuestContactRequests('test-user-id', 'quelquun-dautre@test.com')

    expect(linked).toBe(0)
    const [row] = await getTestDb().select().from(contactRequests).where(eq(contactRequests.id, guest!.id))
    expect(row!.userId).toBeNull()
  })

  it('does not link an unconfirmed guest request', async () => {
    const owner = await createOwner({
      name: 'Owner Unconfirmed',
      slug: 'owner-unconfirmed',
      userId: 'test-owner-id',
      contactMode: EOwnerContactMode.CONTACTS,
    })
    await createAccommodation({ slug: 'res-unconfirmed', ownerId: owner!.id }, [typologyDraft('t1', { nbAvailable: 1 })])
    // Demande visiteur à l'adresse de l'étudiant, jamais confirmée.
    const forged = await caller.contacts.create({ accommodationSlug: 'res-unconfirmed', ...contactInput, phone: '0699999999' })

    const linked = await linkGuestContactRequests('test-user-id', contactInput.email)

    expect(linked).toBe(0)
    const [row] = await getTestDb().select().from(contactRequests).where(eq(contactRequests.id, forged!.id))
    expect(row!.userId).toBeNull()
    const board = await ownerCaller.bailleur.listContactsByResidence({ slug: 'res-unconfirmed' })
    expect(board.items).toHaveLength(0)
    await expect(ownerCaller.bailleur.getContact({ id: forged!.id })).rejects.toThrow(/not found/i)
  })

  it('drops the guest duplicate when the account already applied on the same accommodation', async () => {
    const owner = await createOwner({ name: 'Owner Dup', slug: 'owner-dup', contactMode: EOwnerContactMode.CONTACTS })
    await createAccommodation({ slug: 'res-dup', ownerId: owner!.id }, [typologyDraft('t1', { nbAvailable: 1 })])
    await authenticatedCaller.contacts.create({ accommodationSlug: 'res-dup', ...contactInput })
    const guest = await caller.contacts.create({ accommodationSlug: 'res-dup', ...contactInput })

    // Sans déduplication, cet UPDATE violerait unique(user_id, accommodation_id) et ferait échouer la connexion.
    const linked = await linkGuestContactRequests('test-user-id', contactInput.email)

    expect(linked).toBe(0)
    const remaining = await getTestDb().select().from(contactRequests).where(eq(contactRequests.id, guest!.id))
    expect(remaining).toHaveLength(0)
    const owned = await getTestDb()
      .select()
      .from(contactRequests)
      .where(and(eq(contactRequests.userId, 'test-user-id'), isNull(contactRequests.reviewedAt)))
    expect(owned).toHaveLength(1)
  })
})

describe('contacts.create — nouvelle candidature après la fenêtre de rétention', () => {
  const ageRequest = (id: string, days: number) =>
    getTestDb()
      .update(contactRequests)
      .set({ createdAt: new Date(Date.now() - days * 24 * 3600 * 1000) })
      .where(eq(contactRequests.id, id))

  it('enregistre la nouvelle candidature d’un étudiant dont la précédente est sortie de la fenêtre', async () => {
    const first = await authenticatedCallerRequest('res-reapply')
    await ageRequest(first!.id, 31)

    const second = await authenticatedCaller.contacts.create({ accommodationSlug: 'res-reapply', ...contactInput })

    expect(second).not.toBeNull()
    expect(second!.id).not.toBe(first!.id)
    const rows = await getTestDb().select().from(contactRequests).where(eq(contactRequests.userId, 'test-user-id'))
    expect(rows).toHaveLength(1)
  })

  it('remplace la demande visiteur non confirmée et renvoie le lien', async () => {
    const owner = await createOwner({ name: 'Owner Resend', slug: 'owner-resend', contactMode: EOwnerContactMode.CONTACTS })
    await createAccommodation({ slug: 'res-resend', ownerId: owner!.id }, [typologyDraft('t1', { nbAvailable: 1 })])
    const first = await caller.contacts.create({ accommodationSlug: 'res-resend', ...contactInput })
    sendConfirmationEmail.mockClear()

    const second = await caller.contacts.create({ accommodationSlug: 'res-resend', ...contactInput, phone: '0611111111' })

    expect(second!.id).toBe(first!.id)
    expect(second!.phone).toBe('0611111111')
    expect(sendConfirmationEmail).toHaveBeenCalledOnce()
  })

  it('plafonne les renvois du lien de confirmation à 3 par heure pour une même adresse', async () => {
    const owner = await createOwner({ name: 'Owner Resend Cap', slug: 'owner-resend-cap', contactMode: EOwnerContactMode.CONTACTS })
    await createAccommodation({ slug: 'res-resend-cap', ownerId: owner!.id }, [typologyDraft('t1', { nbAvailable: 1 })])
    await caller.contacts.create({ accommodationSlug: 'res-resend-cap', ...contactInput })
    sendConfirmationEmail.mockClear()

    for (let i = 0; i < 4; i++) {
      const resent = await caller.contacts.create({ accommodationSlug: 'res-resend-cap', ...contactInput })
      expect(resent!.claimToken).toBeTruthy()
    }

    expect(sendConfirmationEmail).toHaveBeenCalledTimes(3)
  })

  it('garde la demande visiteur quand le renvoi du lien échoue', async () => {
    const owner = await createOwner({ name: 'Owner Resend Fail', slug: 'owner-resend-fail', contactMode: EOwnerContactMode.CONTACTS })
    await createAccommodation({ slug: 'res-resend-fail', ownerId: owner!.id }, [typologyDraft('t1', { nbAvailable: 1 })])
    const first = await caller.contacts.create({ accommodationSlug: 'res-resend-fail', ...contactInput })
    sendConfirmationEmail.mockRejectedValueOnce(new Error('Brevo down'))

    await expect(caller.contacts.create({ accommodationSlug: 'res-resend-fail', ...contactInput })).rejects.toThrow()

    const rows = await getTestDb().select().from(contactRequests).where(eq(contactRequests.id, first!.id))
    expect(rows).toHaveLength(1)
  })

  it('à la liaison, la demande visiteur récente l’emporte sur une demande du compte sortie de la fenêtre', async () => {
    const old = await authenticatedCallerRequest('res-relink')
    await ageRequest(old!.id, 31)
    const guest = await caller.contacts.create({ accommodationSlug: 'res-relink', ...contactInput })
    await confirmContactRequest(guest!.id)

    expect(await linkGuestContactRequests('test-user-id', contactInput.email)).toBe(1)

    const owned = await getTestDb().select().from(contactRequests).where(eq(contactRequests.userId, 'test-user-id'))
    expect(owned.map((row) => row.id)).toEqual([guest!.id])
  })
})

describe('contacts.create — disponibilités et liste d’attente', () => {
  const FULL_MESSAGE = "Cette résidence est complète et n'accepte pas de liste d'attente"

  const seedResidence = async (slug: string, nbAvailable: number | null, acceptWaitingList: boolean | null) => {
    const owner = await createOwner({ name: `Owner ${slug}`, slug: `owner-${slug}`, contactMode: EOwnerContactMode.CONTACTS })
    await createAccommodation({ slug, ownerId: owner!.id, acceptWaitingList }, [typologyDraft('t1', { nbTotal: 10, nbAvailable })])
  }

  const cases: Array<{ label: string; nbAvailable: number | null; acceptWaitingList: boolean | null; accepted: boolean }> = [
    { label: 'disponible, sans liste d’attente', nbAvailable: 3, acceptWaitingList: false, accepted: true },
    { label: 'disponible, liste d’attente non renseignée', nbAvailable: 3, acceptWaitingList: null, accepted: true },
    { label: 'disponible, avec liste d’attente', nbAvailable: 3, acceptWaitingList: true, accepted: true },
    { label: 'complète, avec liste d’attente', nbAvailable: 0, acceptWaitingList: true, accepted: true },
    { label: 'complète, sans liste d’attente', nbAvailable: 0, acceptWaitingList: false, accepted: false },
    { label: 'complète, liste d’attente non renseignée', nbAvailable: 0, acceptWaitingList: null, accepted: false },
    { label: 'disponibilité inconnue, avec liste d’attente', nbAvailable: null, acceptWaitingList: true, accepted: true },
    { label: 'disponibilité inconnue, sans liste d’attente', nbAvailable: null, acceptWaitingList: false, accepted: false },
  ]

  for (const { label, nbAvailable, acceptWaitingList, accepted } of cases) {
    it(`${accepted ? 'accepte' : 'refuse'} : ${label}`, async () => {
      const slug = `res-${nbAvailable ?? 'na'}-${acceptWaitingList ?? 'na'}`
      await seedResidence(slug, nbAvailable, acceptWaitingList)

      const request = authenticatedCaller.contacts.create({ accommodationSlug: slug, ...contactInput })

      if (accepted) {
        await expect(request).resolves.toMatchObject({ userId: 'test-user-id' })
      } else {
        await expect(request).rejects.toMatchObject({ code: 'BAD_REQUEST', message: FULL_MESSAGE })
        const rows = await getTestDb().select().from(contactRequests).where(eq(contactRequests.userId, 'test-user-id'))
        expect(rows).toHaveLength(0)
      }
    })
  }

  it('applique la même règle aux visiteurs sans compte', async () => {
    await seedResidence('res-guest-full', 0, false)
    await seedResidence('res-guest-waiting', 0, true)

    await expect(caller.contacts.create({ accommodationSlug: 'res-guest-full', ...contactInput })).rejects.toThrow(FULL_MESSAGE)
    await expect(caller.contacts.create({ accommodationSlug: 'res-guest-waiting', ...contactInput })).resolves.toMatchObject({
      userId: null,
    })
  })

  it('agrège les typologies : une seule typologie disponible suffit', async () => {
    const owner = await createOwner({ name: 'Owner Mixed', slug: 'owner-mixed', contactMode: EOwnerContactMode.CONTACTS })
    await createAccommodation({ slug: 'res-mixed', ownerId: owner!.id, acceptWaitingList: false }, [
      typologyDraft('t1', { nbTotal: 10, nbAvailable: 0 }),
      typologyDraft('t2', { nbTotal: 10, nbAvailable: 1 }),
    ])

    await expect(authenticatedCaller.contacts.create({ accommodationSlug: 'res-mixed', ...contactInput })).resolves.not.toBeNull()
  })

  it('suit les disponibilités mises à jour par le gestionnaire', async () => {
    await seedResidence('res-becomes-full', 2, false)
    const [owner] = await getTestDb().select().from(owners).where(eq(owners.slug, 'owner-res-becomes-full'))
    await getTestDb().update(user).set({ ownerId: owner.id, bailleurRole: 'administrator' }).where(eq(user.id, 'test-owner-id'))

    await ownerCaller.bailleur.updateAvailability({ slug: 'res-becomes-full', availability: [{ type: 't1', nbAvailable: 0 }] })
    await expect(authenticatedCaller.contacts.create({ accommodationSlug: 'res-becomes-full', ...contactInput })).rejects.toThrow(
      FULL_MESSAGE,
    )

    await getTestDb().update(accommodations).set({ acceptWaitingList: true }).where(eq(accommodations.slug, 'res-becomes-full'))
    await expect(authenticatedCaller.contacts.create({ accommodationSlug: 'res-becomes-full', ...contactInput })).resolves.not.toBeNull()
  })

  it('une résidence suspendue reste fermée même avec liste d’attente', async () => {
    await seedResidence('res-suspended-waiting', 0, true)
    await getTestDb()
      .update(accommodations)
      .set({ applicationsSuspendedAt: new Date() })
      .where(eq(accommodations.slug, 'res-suspended-waiting'))

    await expect(authenticatedCaller.contacts.create({ accommodationSlug: 'res-suspended-waiting', ...contactInput })).rejects.toThrow(
      "Cette résidence n'accepte pas les demandes de contact",
    )
  })

  it('une résidence fermée aux candidatures reste fermée même avec liste d’attente', async () => {
    await seedResidence('res-closed-waiting', 0, true)
    await getTestDb().update(accommodations).set({ acceptsApplications: false }).where(eq(accommodations.slug, 'res-closed-waiting'))

    await expect(authenticatedCaller.contacts.create({ accommodationSlug: 'res-closed-waiting', ...contactInput })).rejects.toThrow(
      "Cette résidence n'accepte pas les demandes de contact",
    )
  })
})
