import { describe, expect, it } from 'vitest'
import { emailStatus, isReminderEmailEvent } from './email-status'

describe('emailStatus', () => {
  it('reste « envoyé » sans événement de remise', () => {
    expect(emailStatus([])).toBe('sent')
    expect(emailStatus(['request'])).toBe('sent')
  })

  it('retient l’étape la plus avancée, quel que soit l’ordre de réception', () => {
    expect(emailStatus(['click', 'request', 'delivered'])).toBe('clicked')
    expect(emailStatus(['unique_opened', 'delivered'])).toBe('opened')
    expect(emailStatus(['deferred', 'delivered'])).toBe('delivered')
    expect(emailStatus(['soft_bounce'])).toBe('deferred')
  })

  it('fait primer un échec sur toute progression', () => {
    expect(emailStatus(['request', 'delivered', 'hard_bounce'])).toBe('bounced')
    expect(emailStatus(['invalid_email'])).toBe('bounced')
    expect(emailStatus(['opened', 'blocked'])).toBe('blocked')
    expect(emailStatus(['error', 'opened'])).toBe('error')
  })

  it('ne compte pas une ouverture par proxy ou une plainte comme une lecture', () => {
    expect(emailStatus(['request', 'proxy_open'])).toBe('delivered')
    expect(emailStatus(['request', 'unique_proxy_open'])).toBe('delivered')
    expect(emailStatus(['request', 'spam'])).toBe('delivered')
    expect(emailStatus(['request', 'unsubscribed'])).toBe('opened')
  })
})

describe('isReminderEmailEvent', () => {
  it('reconnaît les noms du webhook Brevo, pas ceux de l’API', () => {
    expect(isReminderEmailEvent('hard_bounce')).toBe(true)
    expect(isReminderEmailEvent('hardBounces')).toBe(false)
  })
})
