import { beforeEach, describe, expect, it, vi } from 'vitest'
// Chargé une fois à la collecte : sinon le premier test paie le chargement à froid de date-fns dans son délai de 5 s.
import { isNotSentError } from './brevo'

const fetchMock = vi.fn()
vi.stubGlobal('fetch', fetchMock)

// Stubber NEXT_PUBLIC_APP_ENV=production rendrait obligatoires toutes les vars `requiredInProd` :
// on surcharge directement l'env validé.
const mockEnv = (overrides: Record<string, unknown>) => {
  vi.doMock('~/server/env', async (importOriginal) => {
    const { env } = await importOriginal<typeof import('~/server/env')>()
    return { env: { ...env, ...overrides } }
  })
}

const RECAP_PARAMS = {
  firstname: 'A',
  ownerName: 'B',
  residences: [{ name: 'R', city: null, nbAvailable: 1, lastUpdatedAt: null, unset: false, incomplete: false }],
  confirmUrl: 'c',
  updateUrl: 'u',
}

describe('brevo service', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ messageId: '<m1@smtp-relay.brevo.com>' }) })
    vi.resetModules()
    vi.stubEnv('BREVO_API_KEY', 'test-api-key')
    vi.stubEnv('BREVO_TEMPLATE_MAGIC_LINK', '2')
    vi.stubEnv('BREVO_TEMPLATE_VALIDATION', '21')
    vi.stubEnv('BREVO_TEMPLATE_RESET_PASSWORD', '23')
    vi.stubEnv('BREVO_TEMPLATE_OWNER_WELCOME', '40')
    vi.stubEnv('BREVO_TEMPLATE_ALERT_CREATION', '43')
    vi.doUnmock('~/server/env')
    // Hors production les destinataires sont réécrits : voir le bloc « redirection hors production ».
    mockEnv({ NEXT_PUBLIC_APP_ENV: 'production' })
  })

  describe('e-mails de péremption des alertes', () => {
    const PARAMS = {
      alertName: 'Lyon',
      alertsUrl: 'a',
      foundViaMleUrl: 'm',
      foundElsewhereUrl: 'e',
      stillSearchingUrl: 's',
      noLongerSearchingUrl: 'n',
    }

    it.each([
      'sendAlertExpiryReminderEmail',
      'sendAlertDeactivationEmail',
    ] as const)('%s ne part pas en staging sans force', async (name) => {
      mockEnv({ NEXT_PUBLIC_APP_ENV: 'staging' })
      const brevo = await import('./brevo')

      await brevo[name]('user@test.com', PARAMS)

      expect(fetchMock).not.toHaveBeenCalled()
    })

    it.each([
      'sendAlertExpiryReminderEmail',
      'sendAlertDeactivationEmail',
    ] as const)('%s part en staging avec force, liens compris', async (name) => {
      mockEnv({ NEXT_PUBLIC_APP_ENV: 'staging' })
      const brevo = await import('./brevo')

      await brevo[name]('user@test.com', PARAMS, { force: true })

      expect(JSON.parse(fetchMock.mock.calls[0][1].body).params).toEqual(PARAMS)
    })
  })

  describe('redirection hors production', () => {
    const REDIRECTED = 'user.at.test.com@qa-mail.monlogementetudiant.beta.gouv.fr'

    it.each(['staging', 'development'])('réécrit le destinataire des templates en %s', async (appEnv) => {
      mockEnv({ NEXT_PUBLIC_APP_ENV: appEnv })
      const { sendTemplateEmail } = await import('./brevo')

      await sendTemplateEmail({ to: 'user@test.com', templateId: 2 })

      expect(JSON.parse(fetchMock.mock.calls[0][1].body).to).toEqual([{ email: REDIRECTED }])
    })

    it('réécrit le destinataire quand NEXT_PUBLIC_APP_ENV est absent', async () => {
      vi.doUnmock('~/server/env')
      vi.stubEnv('NEXT_PUBLIC_APP_ENV', undefined)
      const { sendTemplateEmail } = await import('./brevo')

      await sendTemplateEmail({ to: 'user@test.com', templateId: 2 })

      expect(JSON.parse(fetchMock.mock.calls[0][1].body).to).toEqual([{ email: REDIRECTED }])
    })

    it('ne réécrit pas les mails bruts internes', async () => {
      mockEnv({ NEXT_PUBLIC_APP_ENV: 'staging' })
      const { sendRawEmail } = await import('./brevo')

      await sendRawEmail({ to: ['ops@beta.gouv.fr'], subject: 'Échec', textContent: 'stack' })

      expect(JSON.parse(fetchMock.mock.calls[0][1].body).to).toEqual([{ email: 'ops@beta.gouv.fr' }])
    })

    it.each(['staging', 'development'])('envoie le refus d’une demande de contact vers le Mailpit en %s', async (appEnv) => {
      mockEnv({ NEXT_PUBLIC_APP_ENV: appEnv, BREVO_TEMPLATE_CONTACT_NOT_RETAINED: 67 })
      const { sendContactRequestNotRetainedEmail } = await import('./brevo')

      await sendContactRequestNotRetainedEmail('user@test.com', {
        residenceName: 'Courtilles',
        cityName: 'Chartres',
        ownerName: '3F',
        searchUrl: 's',
        alertUrl: 'a',
      })

      const body = JSON.parse(fetchMock.mock.calls[0][1].body)
      expect(body.to).toEqual([{ email: REDIRECTED }])
      expect(body.templateId).toBe(67)
    })

    it('utilise BREVO_REDIRECT_DOMAIN', async () => {
      mockEnv({ NEXT_PUBLIC_APP_ENV: 'staging', BREVO_REDIRECT_DOMAIN: 'qa.example.org' })
      const { sendTemplateEmail } = await import('./brevo')

      await sendTemplateEmail({ to: 'user@test.com', templateId: 2 })

      expect(JSON.parse(fetchMock.mock.calls[0][1].body).to).toEqual([{ email: 'user.at.test.com@qa.example.org' }])
    })
  })

  describe('sendTemplateEmail', () => {
    it('renvoie le messageId Brevo', async () => {
      const { sendTemplateEmail } = await import('./brevo')
      await expect(sendTemplateEmail({ to: 'a@b.fr', templateId: 2 })).resolves.toBe('<m1@smtp-relay.brevo.com>')
    })

    it('renvoie null et avertit si Brevo ne renvoie pas de messageId', async () => {
      const warn = vi.spyOn(console, 'warn').mockReturnValue(undefined)
      fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({}) })
      const { sendTemplateEmail } = await import('./brevo')
      await expect(sendTemplateEmail({ to: 'a@b.fr', templateId: 2 })).resolves.toBeNull()
      expect(warn).toHaveBeenCalledOnce()
      expect(warn.mock.calls[0][0]).not.toContain('a@b.fr')
      warn.mockRestore()
    })

    it('renvoie null si le corps de la réponse n’est pas du JSON', async () => {
      const warn = vi.spyOn(console, 'warn').mockReturnValue(undefined)
      fetchMock.mockResolvedValueOnce({
        ok: true,
        json: async () => {
          throw new SyntaxError('Unexpected token')
        },
      })
      const { sendTemplateEmail } = await import('./brevo')
      await expect(sendTemplateEmail({ to: 'a@b.fr', templateId: 2 })).resolves.toBeNull()
      expect(warn).toHaveBeenCalledOnce()
      warn.mockRestore()
    })

    it("étiquette l'alerte d'inactivité par type et motifs", async () => {
      vi.stubEnv('BREVO_TEMPLATE_APPLICATIONS_INACTIVITY_WARNING', '77')
      const { sendApplicationsInactivityWarningEmail } = await import('./brevo')
      await sendApplicationsInactivityWarningEmail(
        'a@b.fr',
        { firstname: 'A', ownerName: 'B', residences: ['R'], url: 'u' },
        { reasons: ['unprocessed_applications', 'stale_availability', 'unprocessed_applications'] },
      )
      expect(JSON.parse(fetchMock.mock.calls[0][1].body).tags).toEqual(['relance-alerte-inactivite', 'motif-candidatures', 'motif-dispos'])
    })

    it('renvoie null sans appeler Brevo hors production', async () => {
      mockEnv({ NEXT_PUBLIC_APP_ENV: 'staging' })
      const { sendAvailabilityMonthlyRecapEmail } = await import('./brevo')
      await expect(sendAvailabilityMonthlyRecapEmail('a@b.fr', RECAP_PARAMS)).resolves.toBeNull()
      expect(fetchMock).not.toHaveBeenCalled()
    })

    it('sends request with templateId and params', async () => {
      const { sendTemplateEmail } = await import('./brevo')

      await sendTemplateEmail({
        to: 'user@test.com',
        templateId: 2,
        params: { MAGIC_LINK: 'https://example.com/magic' },
      })

      expect(fetchMock).toHaveBeenCalledOnce()
      const [url, options] = fetchMock.mock.calls[0]
      expect(url).toBe('https://api.brevo.com/v3/smtp/email')
      expect(options.method).toBe('POST')
      expect(options.headers['api-key']).toBe('test-api-key')

      const body = JSON.parse(options.body)
      expect(body).toEqual({
        to: [{ email: 'user@test.com' }],
        templateId: 2,
        replyTo: { email: 'no-reply@monlogementetudiant.beta.gouv.fr' },
        params: { MAGIC_LINK: 'https://example.com/magic' },
      })
    })

    it('throws when BREVO_API_KEY is not set', async () => {
      vi.doUnmock('~/server/env')
      vi.stubEnv('BREVO_API_KEY', '')

      await expect(import('./brevo')).rejects.toThrow('BREVO_API_KEY is required')
    })

    it('omits params from body when empty', async () => {
      const { sendTemplateEmail } = await import('./brevo')

      await sendTemplateEmail({ to: 'user@test.com', templateId: 40 })

      const body = JSON.parse(fetchMock.mock.calls[0][1].body)
      expect(body).toEqual({
        to: [{ email: 'user@test.com' }],
        templateId: 40,
        replyTo: { email: 'no-reply@monlogementetudiant.beta.gouv.fr' },
      })
      expect(body.params).toBeUndefined()
    })

    it('throws on non-ok response', async () => {
      fetchMock.mockResolvedValueOnce({
        ok: false,
        status: 400,
        text: async () => 'Bad Request',
      })
      const { sendTemplateEmail } = await import('./brevo')

      await expect(sendTemplateEmail({ to: 'user@test.com', templateId: 2, params: { X: 'y' } })).rejects.toThrow(
        'Brevo email failed: 400 Bad Request',
      )
    })
  })

  describe('sendMagicLinkEmail', () => {
    it('uses template ID 2 with MAGIC_LINK param', async () => {
      const { sendMagicLinkEmail } = await import('./brevo')

      await sendMagicLinkEmail('user@test.com', 'https://example.com/magic')

      const body = JSON.parse(fetchMock.mock.calls[0][1].body)
      expect(body.templateId).toBe(2)
      expect(body.params).toEqual({ MAGIC_LINK: 'https://example.com/magic' })
      expect(body.to).toEqual([{ email: 'user@test.com' }])
    })

    it('adds the OTP_CODE param when a code is sent with the link', async () => {
      const { sendMagicLinkEmail } = await import('./brevo')

      await sendMagicLinkEmail('user@test.com', 'https://example.com/magic', '123456')

      const body = JSON.parse(fetchMock.mock.calls[0][1].body)
      expect(body.params).toEqual({ MAGIC_LINK: 'https://example.com/magic', OTP_CODE: '123456' })
    })
  })

  describe('sendVerificationEmail', () => {
    it('uses template ID 21 with VALIDATION_LINK param', async () => {
      const { sendVerificationEmail } = await import('./brevo')

      await sendVerificationEmail('user@test.com', 'https://example.com/verify')

      const body = JSON.parse(fetchMock.mock.calls[0][1].body)
      expect(body.templateId).toBe(21)
      expect(body.params).toEqual({ VALIDATION_LINK: 'https://example.com/verify' })
      expect(body.to).toEqual([{ email: 'user@test.com' }])
    })
  })

  describe('sendStudentWelcomeEmail', () => {
    it('uses template ID 58 without params', async () => {
      const { sendStudentWelcomeEmail } = await import('./brevo')

      await sendStudentWelcomeEmail('user@test.com')

      const body = JSON.parse(fetchMock.mock.calls[0][1].body)
      expect(body.templateId).toBe(58)
      expect(body.params).toBeUndefined()
      expect(body.to).toEqual([{ email: 'user@test.com' }])
    })
  })

  describe('sendStudentAccountDeletedEmail', () => {
    it('envoie le template 99 avec le nom et l’e-mail du compte supprimé', async () => {
      const { sendStudentAccountDeletedEmail } = await import('./brevo')

      await sendStudentAccountDeletedEmail('user@test.com', { fullName: 'Camille Durand' })

      const body = JSON.parse(fetchMock.mock.calls[0][1].body)
      expect(body.templateId).toBe(99)
      expect(body.params).toEqual({ STUDENT_FULL_NAME: 'Camille Durand', STUDENT_EMAIL: 'user@test.com' })
    })
  })

  describe('sendStudentAccountDeletionWarningEmail', () => {
    it('envoie le template 100 avec le délai et la date de suppression', async () => {
      const { sendStudentAccountDeletionWarningEmail } = await import('./brevo')

      await sendStudentAccountDeletionWarningEmail('user@test.com', { delay: '3 mois', deletionDate: new Date('2027-03-15T10:00:00Z') })

      const body = JSON.parse(fetchMock.mock.calls[0][1].body)
      expect(body.templateId).toBe(100)
      expect(body.params).toEqual({ DELAY_BEFORE_DELETION: '3 mois', DELETION_DATE: expect.stringContaining('15 mars 2027') })
    })
  })

  describe('sendResetPasswordEmail', () => {
    it('uses template ID 23 with RESET_LINK param', async () => {
      const { sendResetPasswordEmail } = await import('./brevo')

      await sendResetPasswordEmail('user@test.com', 'https://example.com/reset')

      const body = JSON.parse(fetchMock.mock.calls[0][1].body)
      expect(body.templateId).toBe(23)
      expect(body.params).toEqual({ RESET_LINK: 'https://example.com/reset' })
      expect(body.to).toEqual([{ email: 'user@test.com' }])
    })
  })

  describe('sendOwnerWelcomeEmail', () => {
    it('uses template ID 40 without params', async () => {
      const { sendOwnerWelcomeEmail } = await import('./brevo')

      await sendOwnerWelcomeEmail('owner@test.com', { firstname: 'Jean', lastname: 'Dupont', isAdministrator: false })

      const body = JSON.parse(fetchMock.mock.calls[0][1].body)
      expect(body).toEqual({
        to: [{ email: 'owner@test.com' }],
        templateId: 40,
        replyTo: { email: 'no-reply@monlogementetudiant.beta.gouv.fr' },
      })
      expect(body.params).toBeUndefined()
    })
  })

  describe('sendAdminResetPasswordEmail', () => {
    it('uses template ID 50 without params', async () => {
      vi.stubEnv('BREVO_TEMPLATE_ADMIN_RESET_PASSWORD', '50')
      const { sendAdminResetPasswordEmail } = await import('./brevo')

      await sendAdminResetPasswordEmail('student@test.com')

      const body = JSON.parse(fetchMock.mock.calls[0][1].body)
      expect(body).toEqual({
        to: [{ email: 'student@test.com' }],
        templateId: 50,
        replyTo: { email: 'no-reply@monlogementetudiant.beta.gouv.fr' },
      })
      expect(body.params).toBeUndefined()
    })
  })

  describe('sendApplicationsManagementGrantedEmail', () => {
    it('envoie le template dédié avec les résidences attribuées', async () => {
      vi.stubEnv('BREVO_TEMPLATE_APPLICATIONS_MANAGEMENT_GRANTED', '59')
      const { sendApplicationsManagementGrantedEmail } = await import('./brevo')

      await sendApplicationsManagementGrantedEmail('gest@test.com', {
        firstname: 'Jean',
        ownerName: 'Crous Paris',
        residences: ['Res A', 'Res B'],
        residencesCount: 2,
        url: 'https://example.com/bailleur/contacts',
      })

      const body = JSON.parse(fetchMock.mock.calls[0][1].body)
      expect(body).toEqual({
        to: [{ email: 'gest@test.com' }],
        templateId: 59,
        replyTo: { email: 'no-reply@monlogementetudiant.beta.gouv.fr' },
        params: {
          FIRSTNAME: 'Jean',
          OWNER_NAME: 'Crous Paris',
          RESIDENCES: ['Res A', 'Res B'],
          RESIDENCES_COUNT: '2',
          LINK: 'https://example.com/bailleur/contacts',
        },
      })
    })
  })

  describe('sendApplicationsSuspendedEmail', () => {
    it('envoie le template dédié avec la résidence et son auteur', async () => {
      vi.stubEnv('BREVO_TEMPLATE_APPLICATIONS_SUSPENDED', '60')
      const { sendApplicationsSuspendedEmail } = await import('./brevo')

      await sendApplicationsSuspendedEmail('admin@test.com', {
        firstname: 'Alice',
        residenceName: 'Res A',
        suspendedBy: 'Jean Dupont',
        ownerName: 'Crous Paris',
        suspendedAt: '21 septembre 2026 à 10:00',
        url: 'https://example.com/bailleur/contacts/res-a',
      })

      const body = JSON.parse(fetchMock.mock.calls[0][1].body)
      expect(body.templateId).toBe(60)
      expect(body.params).toEqual({
        FIRSTNAME: 'Alice',
        RESIDENCE_NAME: 'Res A',
        SUSPENDED_BY: 'Jean Dupont',
        OWNER_NAME: 'Crous Paris',
        SUSPENDED_AT: '21 septembre 2026 à 10:00',
        LINK: 'https://example.com/bailleur/contacts/res-a',
      })
    })
  })

  describe('sendAlertCreationConfirmationEmail', () => {
    it('uses template ID 43 avec alertName, maxBudget et les valeurs par défaut pour city et academy', async () => {
      const { sendAlertCreationConfirmationEmail } = await import('./brevo')

      await sendAlertCreationConfirmationEmail('student@test.com', {
        alertName: 'Mon alerte Paris',
        maxBudget: 600,
      })

      const body = JSON.parse(fetchMock.mock.calls[0][1].body)
      expect(body.templateId).toBe(43)
      expect(body.to).toEqual([{ email: 'student@test.com' }])
      expect(body.params.alertName).toBe('Mon alerte Paris')
      expect(body.params.maxBudget).toBe('600')
      expect(body.params.city).toBe('Non définie')
      expect(body.params.academy).toBe('Non définie')
    })

    it('inclut la valeur de city quand elle est fournie', async () => {
      const { sendAlertCreationConfirmationEmail } = await import('./brevo')

      await sendAlertCreationConfirmationEmail('student@test.com', {
        alertName: 'Mon alerte',
        city: 'Lyon',
        maxBudget: 500,
      })

      const body = JSON.parse(fetchMock.mock.calls[0][1].body)
      expect(body.params.city).toBe('Lyon')
      expect(body.params.academy).toBe('Non définie')
    })

    it('inclut la valeur de academy quand elle est fournie', async () => {
      const { sendAlertCreationConfirmationEmail } = await import('./brevo')

      await sendAlertCreationConfirmationEmail('student@test.com', {
        alertName: 'Mon alerte',
        academy: 'Académie de Bordeaux',
        maxBudget: 450,
      })

      const body = JSON.parse(fetchMock.mock.calls[0][1].body)
      expect(body.params.academy).toBe('Académie de Bordeaux')
      expect(body.params.city).toBe('Non définie')
    })

    it("ne propage pas l'erreur si l'envoi échoue", async () => {
      fetchMock.mockResolvedValueOnce({ ok: false, status: 500, text: async () => 'Internal Server Error' })
      const { sendAlertCreationConfirmationEmail } = await import('./brevo')

      await expect(
        sendAlertCreationConfirmationEmail('student@test.com', { alertName: 'Mon alerte', maxBudget: 500 }),
      ).resolves.toBeUndefined()
    })
  })

  describe('syncBrevoOwnerCreated', () => {
    it('sends COMPTE_ESPACE_GESTIONNAIRE and DATE_CREATION_COMPTE_ESPACE_GESTIONNAIRE attributes when contacts URL is set', async () => {
      vi.stubEnv('BREVO_CONTACTS_API_URL', 'https://api.brevo.com/v3/contacts')
      const { syncBrevoOwnerCreated } = await import('./brevo')

      await syncBrevoOwnerCreated('owner@test.com', { firstname: 'Jean', lastname: 'Dupont', isAdministrator: true })

      expect(fetchMock).toHaveBeenCalledOnce()
      const [url, options] = fetchMock.mock.calls[0]
      expect(url).toBe('https://api.brevo.com/v3/contacts')
      expect(options.method).toBe('POST')

      const body = JSON.parse(options.body)
      expect(body.email).toEqual('owner@test.com')
      expect(body.attributes.COMPTE_ESPACE_GESTIONNAIRE).toEqual(true)
      expect(body.attributes.DATE_CREATION_COMPTE_ESPACE_GESTIONNAIRE).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(body.attributes.ADMIN).toEqual(true)
      expect(body.attributes.NOM).toEqual('Dupont')
      expect(body.attributes.PRENOM).toEqual('Jean')
      expect(body.updateEnabled).toEqual(true)
    })

    it('uses the provided createdAt for DATE_CREATION_COMPTE_ESPACE_GESTIONNAIRE when given', async () => {
      vi.stubEnv('BREVO_CONTACTS_API_URL', 'https://api.brevo.com/v3/contacts')
      const { syncBrevoOwnerCreated } = await import('./brevo')

      await syncBrevoOwnerCreated('owner@test.com', {
        firstname: 'Jean',
        lastname: 'Dupont',
        createdAt: new Date('2021-03-15T10:30:00.000Z'),
        isAdministrator: false,
      })

      const body = JSON.parse(fetchMock.mock.calls[0][1].body)
      expect(body.attributes.DATE_CREATION_COMPTE_ESPACE_GESTIONNAIRE).toBe('2021-03-15')
      expect(body.attributes.ADMIN).toBe(false)
    })
  })

  describe('syncBrevoOwnerAdministrator', () => {
    it('sends only the ADMIN attribute', async () => {
      vi.stubEnv('BREVO_CONTACTS_API_URL', 'https://api.brevo.com/v3/contacts')
      const { syncBrevoOwnerAdministrator } = await import('./brevo')

      await syncBrevoOwnerAdministrator('owner@test.com', true)

      const body = JSON.parse(fetchMock.mock.calls[0][1].body)
      expect(body.email).toBe('owner@test.com')
      expect(body.attributes).toEqual({ ADMIN: true })
      expect(body.updateEnabled).toBe(true)
    })
  })

  describe('syncBrevoStudentCreated', () => {
    it('sends COMPTE_ESPACE_GESTIONNAIRE false with an empty DATE_CREATION_COMPTE_ESPACE_GESTIONNAIRE', async () => {
      vi.stubEnv('BREVO_CONTACTS_API_URL', 'https://api.brevo.com/v3/contacts')
      const { syncBrevoStudentCreated } = await import('./brevo')

      await syncBrevoStudentCreated('student@test.com', { firstname: 'Marie', lastname: 'Martin' })

      expect(fetchMock).toHaveBeenCalledOnce()
      const [url, options] = fetchMock.mock.calls[0]
      expect(url).toBe('https://api.brevo.com/v3/contacts')

      const body = JSON.parse(options.body)
      expect(body.email).toEqual('student@test.com')
      expect(body.attributes.COMPTE_ESPACE_GESTIONNAIRE).toEqual(false)
      expect(body.attributes.DATE_CREATION_COMPTE_ESPACE_GESTIONNAIRE).toEqual('')
      expect(body.attributes.ADMIN).toEqual(false)
      expect(body.attributes.NOM).toEqual('Martin')
      expect(body.attributes.PRENOM).toEqual('Marie')
      expect(body.updateEnabled).toEqual(true)
    })
  })

  describe('syncBrevoDataUpdated', () => {
    it('sends DATE_DERNIERE_MAJ_DONNEES attribute when contacts URL is set', async () => {
      vi.stubEnv('BREVO_CONTACTS_API_URL', 'https://api.brevo.com/v3/contacts')
      const { syncBrevoDataUpdated } = await import('./brevo')

      await syncBrevoDataUpdated('owner@test.com')

      expect(fetchMock).toHaveBeenCalledOnce()
      const [url, options] = fetchMock.mock.calls[0]
      expect(url).toBe('https://api.brevo.com/v3/contacts')

      const body = JSON.parse(options.body)
      expect(body.email).toBe('owner@test.com')
      expect(body.attributes.DATE_DERNIERE_MAJ_DONNEES).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(body.updateEnabled).toBe(true)
    })
  })
})

describe('availabilityRecapParams', () => {
  it('formate les résidences pour le template Brevo', async () => {
    const { availabilityRecapParams } = await import('./brevo')

    expect(
      availabilityRecapParams({
        firstname: 'Alice',
        ownerName: 'Bailleur A',
        residences: [
          { name: 'Res A', city: 'Lyon', nbAvailable: 3, lastUpdatedAt: new Date('2026-03-12T23:30:00Z'), unset: false, incomplete: false },
          { name: 'Res B', city: null, nbAvailable: 1, lastUpdatedAt: null, unset: false, incomplete: false },
          {
            name: 'Res C',
            city: 'Lille',
            nbAvailable: 0,
            lastUpdatedAt: new Date('2026-03-08T10:00:00Z'),
            unset: false,
            incomplete: false,
          },
        ],
        confirmUrl: 'https://exemple.fr/confirmer',
        updateUrl: 'https://exemple.fr/residences',
      }),
    ).toEqual({
      FIRSTNAME: 'Alice',
      OWNER_NAME: 'Bailleur A',
      RESIDENCES: [
        { NAME: 'Res A', CITY: 'Lyon', AVAILABLE: 3, AVAILABLE_LABEL: '3 disponibilités', UPDATED_AT: '13 mars 2026', UNSET: false },
        { NAME: 'Res B', CITY: '', AVAILABLE: 1, AVAILABLE_LABEL: '1 disponibilité', UPDATED_AT: 'non renseignée', UNSET: false },
        { NAME: 'Res C', CITY: 'Lille', AVAILABLE: 0, AVAILABLE_LABEL: 'Aucune disponibilité', UPDATED_AT: '8 mars 2026', UNSET: false },
      ],
      CONFIRM_HIDDEN: false,
      HAS_UNSET: false,
      RESIDENCES_COUNT: '3',
      CONFIRM_LINK: 'https://exemple.fr/confirmer',
      UPDATE_LINK: 'https://exemple.fr/residences',
      DEADLINE: '',
    })
  })

  it('ne masque « Rien n’a changé » que si aucune résidence n’a de disponibilité renseignée', async () => {
    const { availabilityRecapParams } = await import('./brevo')
    const params = (residences: { unset: boolean; incomplete: boolean }[]) =>
      availabilityRecapParams({
        firstname: 'Alice',
        ownerName: 'Bailleur A',
        residences: residences.map((flags, i) => ({ name: `Res ${i}`, city: null, nbAvailable: 0, lastUpdatedAt: null, ...flags })),
        confirmUrl: 'c',
        updateUrl: 'u',
      })

    const mixed = params([
      { unset: false, incomplete: false },
      { unset: true, incomplete: true },
    ])
    expect(mixed).toMatchObject({ CONFIRM_HIDDEN: false, HAS_UNSET: true })
    expect(mixed.RESIDENCES[1]).toMatchObject({ UNSET: true, AVAILABLE_LABEL: 'Non communiquée' })
    expect(params([{ unset: false, incomplete: true }])).toMatchObject({ CONFIRM_HIDDEN: false, HAS_UNSET: true })
    expect(
      params([
        { unset: true, incomplete: true },
        { unset: true, incomplete: true },
      ]),
    ).toMatchObject({ CONFIRM_HIDDEN: true, HAS_UNSET: false })
    expect(params([{ unset: false, incomplete: false }])).toMatchObject({ CONFIRM_HIDDEN: false, HAS_UNSET: false })
  })

  it('ajoute la date limite de l’alerte', async () => {
    const { availabilityRecapParams } = await import('./brevo')

    expect(
      availabilityRecapParams({
        firstname: 'Alice',
        ownerName: 'Bailleur A',
        residences: [],
        confirmUrl: 'https://exemple.fr/confirmer',
        updateUrl: 'https://exemple.fr/residences',
        deadline: new Date('2026-11-13T05:30:00Z'),
      }).DEADLINE,
    ).toBe('13 novembre 2026')
  })
})

describe('isNotSentError', () => {
  const fetchFailed = (code: string) => new TypeError('fetch failed', { cause: Object.assign(new Error(code), { code }) })

  it('reconnaît un échec avant envoi (connexion refusée, DNS)', () => {
    expect(isNotSentError(fetchFailed('ECONNREFUSED'))).toBe(true)
    expect(isNotSentError(fetchFailed('ENOTFOUND'))).toBe(true)
  })

  it("laisse inconnue l'issue d'une coupure en cours d'échange ou d'un délai dépassé", () => {
    expect(isNotSentError(fetchFailed('ECONNRESET'))).toBe(false)
    expect(isNotSentError(new DOMException('The operation was aborted due to timeout', 'TimeoutError'))).toBe(false)
  })
})
