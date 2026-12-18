import { setTimeout as delay } from 'node:timers/promises'
import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3'
import { DeleteMessageCommand, ReceiveMessageCommand, type Message } from '@aws-sdk/client-sqs'
import { GetCommand } from '@aws-sdk/lib-dynamodb'
import {
  createLogger, dbClient, detectType, jobKey, jobStore, loadConfig, messageSchema, outputKey,
  s3Client, sqsClient, type Job, type JobMessage,
} from '@fileproc/shared'
import { transform } from './transform'

const config = loadConfig('worker')
const { logger, jobLogger } = createLogger('worker')
const db = dbClient()
const jobs = jobStore(db, config.TABLE_NAME, logger)
const sqs = sqsClient()
const s3 = s3Client()
const shutdown = new AbortController()
const finalAttempt = 3 // Match the queue's maxReceiveCount before SQS moves the message to the DLQ.

async function readInput({ bucket, key, fileType }: JobMessage) {
  // An explicit retry bypasses Lambda. Read at most one extra byte to detect oversize uploads.
  const object = await s3.send(new GetObjectCommand({
    Bucket: bucket, Key: key, Range: 'bytes=0-' + config.MAX_UPLOAD_BYTES,
  }))
  const bytes = await object.Body?.transformToByteArray()
  if (!bytes || bytes.length > config.MAX_UPLOAD_BYTES || detectType(bytes) !== fileType) {
    throw new Error('Invalid upload')
  }
  return bytes
}

async function handle(message: Message) {
  const attempt = Number(message.Attributes?.ApproximateReceiveCount ?? 1)
  let input: JobMessage
  try {
    input = messageSchema.parse(JSON.parse(message.Body ?? ''))
  } catch {
    logger.error({ jobId: null, attempt, messageId: message.MessageId }, 'Invalid queue message')
    return
  }

  const { jobId, fileType } = input
  const log = jobLogger(jobId).child({ attempt })
  const acknowledge = () => sqs.send(new DeleteMessageCommand({
    QueueUrl: config.QUEUE_URL, ReceiptHandle: message.ReceiptHandle,
  }))
  // SDK and parser messages can include request or file data. Keep only the operation and error name.
  let failure = 'Could not read the job.'
  try {
    const { Item } = await db.send(new GetCommand({
      TableName: config.TABLE_NAME, Key: jobKey(jobId), ConsistentRead: true,
    }))
    const job = Item as Job | undefined
    if (!job || job.inputKey !== input.key || input.bucket !== config.UPLOADS_BUCKET ||
        job.fileType !== fileType) {
      log.error('Message does not match the job')
      return
    }
    if (job.status === 'completed') {
      failure = 'Could not acknowledge the duplicate message.'
      await acknowledge()
      log.info('Skipped completed job')
      return
    }
    // Leave terminal failures on the queue so SQS can redrive them to the DLQ.
    if (job.status === 'failed') return

    failure = 'Could not start processing.'
    if (!await jobs.update(jobId, { status: 'processing' })) return
    log.info('Processing upload')
    failure = 'The upload is missing, too large, or has an invalid file signature.'
    const bytes = await readInput(input)
    failure = fileType === 'pdf' ? 'Could not read the PDF.' : 'Could not decode the image.'
    const output = await transform(bytes, fileType)
    // A redelivery writes the same S3 key, even if an earlier worker crashed after PutObject.
    const key = outputKey(jobId, fileType)
    failure = 'Could not save the output.'
    await s3.send(new PutObjectCommand({
      Bucket: config.OUTPUTS_BUCKET, Key: key, Body: output.body, ContentType: output.contentType,
    }))
    failure = 'Could not record the completed job.'
    if (!await jobs.update(jobId, { status: 'completed', outputKey: key, result: output.result })) return
    failure = 'Could not acknowledge the completed job.'
    await acknowledge()
    log.info('Job completed')
  } catch (error) {
    log.error({ error: failure, name: error instanceof Error ? error.name : 'UnknownError' }, 'Attempt failed')
    // Without DeleteMessage, SQS retries after the visibility timeout.
    if (attempt >= finalAttempt) {
      try {
        await jobs.update(jobId, { status: 'failed', error: failure })
      } catch (writeError) {
        log.error({ error: writeError instanceof Error ? writeError.name : 'UnknownError' }, 'Could not record failure')
      }
    }
  }
}

async function poll() {
  logger.info('Worker listening')
  while (!shutdown.signal.aborted) {
    try {
      const { Messages } = await sqs.send(new ReceiveMessageCommand({
        QueueUrl: config.QUEUE_URL, WaitTimeSeconds: 20, MaxNumberOfMessages: 5,
        MessageSystemAttributeNames: ['ApproximateReceiveCount'],
      }), { abortSignal: shutdown.signal })
      for (const message of Messages ?? []) {
        if (shutdown.signal.aborted) break
        await handle(message)
      }
    } catch (error) {
      if (shutdown.signal.aborted) break
      logger.error({ error: error instanceof Error ? error.name : 'UnknownError' }, 'Queue poll failed')
      await delay(1000)
    }
  }
  sqs.destroy()
  s3.destroy()
  db.destroy()
  logger.info('Worker stopped')
}

// Interrupt only the long poll. The current job keeps its clients until processing finishes.
process.once('SIGTERM', () => shutdown.abort())
process.once('SIGINT', () => shutdown.abort())
void poll()
