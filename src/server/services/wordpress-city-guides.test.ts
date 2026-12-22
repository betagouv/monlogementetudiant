import { beforeEach, describe, expect, it, vi } from 'vitest'

const fetchMock = vi.fn()
vi.stubGlobal('fetch', fetchMock)

function jsonResponse(body: unknown, ok = true, status = 200) {
  return { ok, status, json: async () => body }
}

const guides = [
  { slug: 'creteil', link: 'https://info.monlogementetudiant.beta.gouv.fr/preparer-sa-vie-etudiante/creteil/' },
  { slug: 'villeneuve-dascq', link: 'https://info.monlogementetudiant.beta.gouv.fr/preparer-sa-vie-etudiante/villeneuve-dascq/' },
]

describe('wordpress city guides service', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    vi.resetModules()
  })

  it('returns the guide URL of a city that has one', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(guides))

    const { getWordpressCityGuideUrl } = await import('./wordpress-city-guides')

    await expect(getWordpressCityGuideUrl('villeneuve-dascq')).resolves.toBe(
      'https://info.monlogementetudiant.beta.gouv.fr/preparer-sa-vie-etudiante/villeneuve-dascq/',
    )
    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://info.monlogementetudiant.beta.gouv.fr/wp-json/wp/v2/pages?parent=28&per_page=100&status=publish&_fields=slug%2Clink',
    )
  })

  it('returns null for a city without guide', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(guides))

    const { getWordpressCityGuideUrl } = await import('./wordpress-city-guides')

    await expect(getWordpressCityGuideUrl('vitry-sur-seine')).resolves.toBeNull()
  })

  it('does not call WordPress without city slug', async () => {
    const { getWordpressCityGuideUrl } = await import('./wordpress-city-guides')

    await expect(getWordpressCityGuideUrl(null)).resolves.toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('returns null when WordPress fails or answers an unexpected payload', async () => {
    const { getWordpressCityGuideUrl } = await import('./wordpress-city-guides')

    fetchMock.mockResolvedValueOnce(jsonResponse({}, false, 500))
    await expect(getWordpressCityGuideUrl('creteil')).resolves.toBeNull()

    fetchMock.mockResolvedValueOnce(jsonResponse({ code: 'rest_error' }))
    await expect(getWordpressCityGuideUrl('creteil')).resolves.toBeNull()

    fetchMock.mockRejectedValueOnce(new Error('timeout'))
    await expect(getWordpressCityGuideUrl('creteil')).resolves.toBeNull()
  })
})
