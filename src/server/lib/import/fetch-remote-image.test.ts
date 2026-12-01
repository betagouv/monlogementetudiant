import { describe, expect, it, vi } from 'vitest'
import { fetchRemoteImage, isPublicAddress } from './fetch-remote-image'

describe('isPublicAddress', () => {
  it('refuse les réseaux internes', () => {
    for (const address of [
      '127.0.0.1',
      '10.1.2.3',
      '172.20.0.1',
      '192.168.1.1',
      '169.254.169.254',
      '100.64.0.1',
      '::1',
      'fd00::1',
      'fe80::1',
      '::ffff:127.0.0.1',
    ]) {
      expect(isPublicAddress(address), address).toBe(false)
    }
  })

  it('accepte une adresse publique', () => {
    expect(isPublicAddress('203.0.113.7')).toBe(true)
    expect(isPublicAddress('2001:db8::1')).toBe(true)
  })
})

describe('fetchRemoteImage', () => {
  it('ne contacte jamais une adresse interne', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    expect(await fetchRemoteImage('http://169.254.169.254/latest/meta-data/')).toBeNull()
    expect(await fetchRemoteImage('http://127.0.0.1:5432/')).toBeNull()
    expect(fetchSpy).not.toHaveBeenCalled()
    fetchSpy.mockRestore()
  })

  it('refuse un contenu qui n’est pas une image reconnue', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{"secret":true}', { status: 200 }))
    expect(await fetchRemoteImage('https://203.0.113.7/photo.jpg')).toBeNull()
    fetchSpy.mockRestore()
  })

  it('accepte un JPEG et en déduit le type depuis ses octets', async () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(jpeg, { status: 200 }))
    expect(await fetchRemoteImage('https://203.0.113.7/photo.png')).toMatchObject({ contentType: 'image/jpeg', ext: 'jpg' })
    fetchSpy.mockRestore()
  })
})
