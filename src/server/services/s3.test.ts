import { beforeEach, describe, expect, it, vi } from 'vitest'
import { imageVariantKeys } from '~/utils/image-variants'

const sendMock = vi.fn()

const mockEnv = vi.hoisted(() => ({
  S3_ENDPOINT: 'https://s3.test.example.com',
  S3_REGION: 'gra',
  S3_BUCKET: 'test-bucket',
  S3_ACCESS_KEY_ID: 'test-key',
  S3_SECRET_ACCESS_KEY: 'test-secret',
}))

vi.mock('~/server/env', () => ({ env: mockEnv }))

vi.mock('@aws-sdk/client-s3', () => {
  return {
    S3Client: class {
      send = sendMock
    },
    PutObjectCommand: class {
      constructor(public input: Record<string, unknown>) {
        Object.assign(this, input)
      }
    },
    DeleteObjectCommand: class {
      constructor(public input: Record<string, unknown>) {
        Object.assign(this, input)
      }
    },
  }
})

describe('s3 service', () => {
  beforeEach(() => {
    sendMock.mockReset()
  })

  describe('generateAccommodationKey', () => {
    it('generates key with correct format', async () => {
      const { generateAccommodationKey } = await import('./s3')
      const key = generateAccommodationKey('jpg')

      expect(key).toMatch(/^accommodations\/[a-f0-9]{32}\.jpg$/)
    })

    it('generates unique keys', async () => {
      const { generateAccommodationKey } = await import('./s3')
      const key1 = generateAccommodationKey('jpg')
      const key2 = generateAccommodationKey('jpg')

      expect(key1).not.toBe(key2)
    })

    it('uses correct extension', async () => {
      const { generateAccommodationKey } = await import('./s3')

      expect(generateAccommodationKey('webp')).toMatch(/\.webp$/)
      expect(generateAccommodationKey('png')).toMatch(/\.png$/)
    })
  })

  describe('uploadFile', () => {
    it('uploads file and returns public URL', async () => {
      sendMock.mockResolvedValue({})
      const { uploadFile } = await import('./s3')

      const url = await uploadFile({
        key: 'accommodations/abc123.jpg',
        body: Buffer.from('fake-image'),
        contentType: 'image/jpeg',
      })

      expect(sendMock).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          Bucket: 'test-bucket',
          Key: 'accommodations/abc123.jpg',
          Body: Buffer.from('fake-image'),
          ContentType: 'image/jpeg',
          ACL: 'public-read',
        }),
      )
      expect(url).toBe('https://test-bucket.s3.test.example.com/accommodations/abc123.jpg')
    })

    it('dépose les variantes publiques à côté de la photo', async () => {
      sendMock.mockResolvedValue({})
      const { uploadFile } = await import('./s3')

      await uploadFile({ key: 'accommodations/abc123.jpg', body: Buffer.from('fake-image'), contentType: 'image/jpeg' })

      const keys = sendMock.mock.calls.map(([command]) => command.Key)
      expect(keys).toEqual(['accommodations/abc123.jpg', ...imageVariantKeys('accommodations/abc123.jpg')])
      expect(sendMock.mock.calls.every(([command]) => command.ACL === 'public-read')).toBe(true)
    })

    it('ne génère aucune variante pour un fichier qui n’est pas une photo', async () => {
      sendMock.mockResolvedValue({})
      const { uploadFile } = await import('./s3')

      await uploadFile({ key: 'accommodations/abc123.gif', body: Buffer.from('fake-image'), contentType: 'image/gif' })

      expect(sendMock).toHaveBeenCalledOnce()
    })

    it('supprime la photo quand le dépôt des variantes échoue', async () => {
      sendMock.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('S3 indisponible')).mockResolvedValue({})
      const { uploadFile } = await import('./s3')

      await expect(
        uploadFile({ key: 'accommodations/abc123.jpg', body: Buffer.from('fake-image'), contentType: 'image/jpeg' }),
      ).rejects.toThrow('S3 indisponible')

      const deleted = sendMock.mock.calls.slice(2).map(([command]) => command.Key)
      expect(deleted).toContain('accommodations/abc123.jpg')
    })
  })

  describe('deleteFile', () => {
    it('supprime la photo et ses variantes', async () => {
      sendMock.mockResolvedValue({})
      const { deleteFile } = await import('./s3')

      await deleteFile('accommodations/abc123.jpg')

      const keys = sendMock.mock.calls.map(([command]) => command.Key)
      expect(keys).toEqual(['accommodations/abc123.jpg', ...imageVariantKeys('accommodations/abc123.jpg')])
    })
  })
})
