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

  it('suit une redirection vers un hôte public', async () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(null, { status: 301, headers: { location: 'https://203.0.113.8/photo.jpg' } }))
      .mockResolvedValueOnce(new Response(jpeg, { status: 200 }))
    expect(await fetchRemoteImage('http://203.0.113.7/photo.jpg')).toMatchObject({ contentType: 'image/jpeg' })
    expect(String(fetchSpy.mock.calls[1]![0])).toBe('https://203.0.113.8/photo.jpg')
    fetchSpy.mockRestore()
  })

  it('refuse une redirection vers une adresse interne sans la contacter', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/latest/meta-data/' } }))
    expect(await fetchRemoteImage('https://203.0.113.7/photo.jpg')).toBeNull()
    expect(fetchSpy).toHaveBeenCalledTimes(1)
    fetchSpy.mockRestore()
  })

  it('abandonne au-delà de 3 redirections', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async () => new Response(null, { status: 302, headers: { location: '/encore' } }))
    expect(await fetchRemoteImage('https://203.0.113.7/photo.jpg')).toBeNull()
    expect(fetchSpy).toHaveBeenCalledTimes(4)
    fetchSpy.mockRestore()
  })

  it.each([
    ['GIF', [...Buffer.from('GIF89a'), 0, 0, 0, 0, 0, 0], 'image/gif', 'gif'],
    ['AVIF', [0, 0, 0, 0x1c, ...Buffer.from('ftypavif'), 0, 0], 'image/avif', 'avif'],
  ])('accepte un %s, comme avant', async (_label, bytes, contentType, ext) => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(new Uint8Array(bytes), { status: 200 }))
    expect(await fetchRemoteImage('https://203.0.113.7/image')).toMatchObject({ contentType, ext })
    fetchSpy.mockRestore()
  })
})
