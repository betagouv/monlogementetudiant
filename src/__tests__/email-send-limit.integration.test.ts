import { describe, expect, it } from 'vitest'
import { tryConsumeEmailSend } from '~/server/services/email-send-limit'
import './helpers/setup-integration'

describe('tryConsumeEmailSend', () => {
  it('plafonne les renvois par adresse, quelle que soit l’IP', async () => {
    for (const ip of ['ip-1', 'ip-2', 'ip-3']) {
      expect(await tryConsumeEmailSend('verification-resend', 'Victime@Exemple.fr', ip)).toBe(true)
    }
    expect(await tryConsumeEmailSend('verification-resend', 'victime@exemple.fr', 'ip-4')).toBe(false)
  })

  it('plafonne les renvois par IP, quelle que soit l’adresse', async () => {
    for (let i = 0; i < 10; i++) {
      expect(await tryConsumeEmailSend('verification-resend', `etudiant${i}@exemple.fr`, 'ip-spam')).toBe(true)
    }
    expect(await tryConsumeEmailSend('verification-resend', 'autre@exemple.fr', 'ip-spam')).toBe(false)
  })
})
