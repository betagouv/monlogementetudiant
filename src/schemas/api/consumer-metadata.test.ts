import { describe, expect, it } from 'vitest'
import { parseConsumerMetadata } from './consumer-metadata'

describe('parseConsumerMetadata', () => {
  it('lit un JSON en chaîne', () => {
    expect(parseConsumerMetadata('{"contact":"a@b.fr","trackingCampaign":"info-jeunes"}')).toEqual({
      contact: 'a@b.fr',
      trackingCampaign: 'info-jeunes',
    })
  })

  it('lit un JSON doublement sérialisé', () => {
    expect(parseConsumerMetadata(JSON.stringify(JSON.stringify({ trackingCampaign: 'info-jeunes' })))).toEqual({
      trackingCampaign: 'info-jeunes',
    })
  })

  it('lit un objet déjà décodé', () => {
    expect(parseConsumerMetadata({ description: 'Usage' })).toEqual({ description: 'Usage' })
  })

  it('écarte une campagne mal formée sans perdre le reste', () => {
    expect(parseConsumerMetadata({ contact: 'x', trackingCampaign: 'Info Jeunes' })).toEqual({ contact: 'x' })
  })

  it.each([null, undefined, '', 'pas du json', '42', '[]'])('renvoie des métadonnées vides pour %s', (raw) => {
    expect(parseConsumerMetadata(raw)).toEqual({})
  })
})
