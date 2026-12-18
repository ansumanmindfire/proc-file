import { GetObjectCommand } from '@aws-sdk/client-s3'
import { SendMessageCommand } from '@aws-sdk/client-sqs'
import { z } from 'zod'
import {
  createLogger, dbClient, detectType, extensionType, jobStore, loadConfig,
  s3Client, sqsClient, type JobMessage,
} from '@fileproc/shared'

const config = loadConfig('validate')
const { logger, jobLogger } = createLogger('validate')
const jobs = jobStore(dbClient(), config.TABLE_NAME, logger)
const s3 = s3Client()
const sqs = sqsClient()
const objectCreated = z.object({
  detail: z.object({
    bucket: z.object({ name: z.string().min(1) }),
    object: z.object({ key: z.string(), size: z.number().int().nonnegative() }),
  }),
})

export async function handler(event: unknown) {
  const { bucket: { name: bucket }, object: { key, size } } = objectCreated.parse(event).detail
  const match = /^uploads\/([^/]+)\/([A-Za-z0-9._-]+)$/.exec(key)
  const jobId = match?.[1]
  if (!jobId || !z.uuid().safeParse(jobId).success || !match?.[2]) {
    logger.warn({ jobId: null }, 'Ignoring object outside the upload key pattern')
    return
  }
  const log = jobLogger(jobId)
  async function reject(error: string) {
    await jobs.update(jobId!, { status: 'failed', error })
    log.warn({ error }, 'Rejected upload')
  }

  try {
    if (!size || size > config.MAX_UPLOAD_BYTES) return await reject('File is empty or exceeds the upload limit.')
    const fileType = extensionType(match[2])
    if (!fileType) return await reject('Unsupported file extension.')
    // Read only enough bytes for the longest supported signature (PNG).
    const { Body } = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key, Range: 'bytes=0-7' }))
    if (!Body) throw new Error('Missing S3 object body')
    if (detectType(await Body.transformToByteArray()) !== fileType) {
      return await reject('File signature does not match the extension.')
    }
    const message: JobMessage = { jobId, bucket, key, fileType }
    await sqs.send(new SendMessageCommand({ QueueUrl: config.QUEUE_URL, MessageBody: JSON.stringify(message) }))
    log.info('Queued upload')
  } catch (error) {
    log.error({ error: error instanceof Error ? error.name : 'UnknownError' }, 'Validation failed')
    // Rethrow so transient AWS errors are counted by Lambda and retried asynchronously.
    throw error
  }
}
