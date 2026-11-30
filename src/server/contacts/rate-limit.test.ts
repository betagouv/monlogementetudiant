import { describe, expect, it, vi } from 'vitest'

vi.mock('~/server/db', () => ({ db: {} }))

const { getClientIp } = await import('./rate-limit')

const request = (headers: Record<string, string>) => ({ headers: new Headers(headers) })

describe('getClientIp', () => {
  it('prend l’IP ajoutée par le routeur, pas celles fournies par le client', () => {
    expect(getClientIp(request({ 'x-forwarded-for': '6.6.6.6, 203.0.113.7' }))).toBe('203.0.113.7')
  })

  it('accepte un en-tête à une seule valeur', () => {
    expect(getClientIp(request({ 'x-forwarded-for': '203.0.113.7' }))).toBe('203.0.113.7')
  })

  it('retombe sur x-real-ip, puis sur null', () => {
    expect(getClientIp(request({ 'x-real-ip': '203.0.113.8' }))).toBe('203.0.113.8')
    expect(getClientIp(request({}))).toBeNull()
    expect(getClientIp(undefined)).toBeNull()
  })
})
