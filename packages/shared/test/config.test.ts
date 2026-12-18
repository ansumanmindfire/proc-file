import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { loadConfig } from '../src/config'
import { s3Client } from '../src/aws'
import { presignClient } from '../src/presign'
import { PutObjectCommand } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'

beforeEach(() => {
  vi.stubEnv('AWS_REGION', 'ap-south-1')
  vi.stubEnv('TABLE_NAME', 'test-table')
  vi.stubEnv('QUEUE_URL', 'https://queue.example.test/queue')
  for (const key of ['AWS_ENDPOINT_URL', 'MAX_UPLOAD_BYTES', 'UPLOADS_BUCKET', 'APP_CONFIG',
    'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'S3_PUBLIC_ENDPOINT']) vi.stubEnv(key, undefined)
})
afterEach(() => { vi.unstubAllEnvs() })

it('requires only the Lambda configuration in AWS and uses standard S3 addressing', () => {
  expect(loadConfig('validate').MAX_UPLOAD_BYTES).toBe(10 * 1024 * 1024)
  expect(s3Client().config.forcePathStyle).toBe(false)
  expect(() => loadConfig('api')).toThrow(/APP_CONFIG/)
  vi.stubEnv('MAX_UPLOAD_BYTES', '0')
  expect(() => loadConfig('validate')).toThrow(/MAX_UPLOAD_BYTES/)
})

it('requires credentials for the emulator and signs the public host and content type', async () => {
  vi.stubEnv('AWS_ENDPOINT_URL', 'http://internal.test:4566')
  expect(() => loadConfig('validate')).toThrow(/AWS_ACCESS_KEY_ID/)
  vi.stubEnv('AWS_ACCESS_KEY_ID', 'test')
  vi.stubEnv('AWS_SECRET_ACCESS_KEY', 'test')
  vi.stubEnv('S3_PUBLIC_ENDPOINT', 'http://public.test:4566')
  expect(s3Client().config.forcePathStyle).toBe(true)
  const url = new URL(await getSignedUrl(presignClient(), new PutObjectCommand({
    Bucket: 'upload-test', Key: 'uploads/example.png', ContentType: 'image/png',
  }), { expiresIn: 300, signableHeaders: new Set(['content-type']) }))
  expect(url.host).toBe('public.test:4566')
  expect(url.pathname).toBe('/upload-test/uploads/example.png')
  expect(url.searchParams.get('X-Amz-SignedHeaders')).toContain('content-type')
  expect(url.searchParams.get('X-Amz-Expires')).toBe('300')
})
