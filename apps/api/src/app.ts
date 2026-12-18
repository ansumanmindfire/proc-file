import { randomUUID } from 'node:crypto'
import express, { type ErrorRequestHandler } from 'express'
import { pinoHttp } from 'pino-http'
import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { SendMessageCommand } from '@aws-sdk/client-sqs'
import { GetCommand, QueryCommand } from '@aws-sdk/lib-dynamodb'
import { z } from 'zod'
import {
  allowedType, dbClient, jobKey, jobStore, presignClient, safeFileName, sqsClient,
  type createLogger, type loadConfig, type Job, type JobMessage,
} from '@fileproc/shared'

const expiresIn = 300
class HttpError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) { super(message) }
}

export function createApp(config: ReturnType<typeof loadConfig<'api'>>, logs: ReturnType<typeof createLogger>) {
  const { logger, jobLogger } = logs
  const app = express()
  const db = dbClient()
  const sqs = sqsClient()
  const signer = presignClient()
  const table = config.TABLE_NAME
  const jobs = jobStore(db, table, logger)
  const uploads = z.strictObject({
    fileName: z.string().trim().min(1).max(255),
    contentType: z.string().min(1),
    sizeBytes: z.number().int().positive().max(config.MAX_UPLOAD_BYTES),
  })

  app.disable('x-powered-by')
  app.use(pinoHttp({
    logger,
    genReqId: (_req, res) => {
      const id = randomUUID()
      res.setHeader('X-Request-Id', id)
      return id
    },
    // Keep headers, query strings and request bodies out of logs.
    serializers: { req: req => ({ method: req.method, id: req.id }), res: res => ({ status: res.statusCode }) },
    autoLogging: false,
  }))
  app.use((req, res, next) => {
    res.on('finish', () => {
      req.log.info({ jobId: res.locals.jobId, route: req.route?.path, status: res.statusCode }, 'Request finished')
    })
    next()
  })
  app.get('/health', (_req, res) => res.json({ status: 'ok' }))
  const api = express.Router()
  app.use('/api', api)
  api.use(express.json({ limit: '4kb' }))
  api.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store')
    next()
  })

  api.post('/uploads', async (req, res) => {
    const body = uploads.safeParse(req.body)
    if (!body.success) throw new HttpError(400, 'INVALID_UPLOAD', 'Provide a name, content type and size between 1 and ' + config.MAX_UPLOAD_BYTES + ' bytes.')
    const { fileName, contentType, sizeBytes } = body.data
    const fileType = allowedType(fileName, contentType)
    if (!fileType) throw new HttpError(400, 'INVALID_TYPE', 'Use a PDF, PNG or JPG with a matching content type.')
    const jobId = randomUUID()
    res.locals.jobId = jobId
    const now = new Date().toISOString()
    const inputKey = 'uploads/' + jobId + '/' + safeFileName(fileName)
    const job: Job = {
      ...jobKey(jobId), gsi1pk: 'JOBS', gsi1sk: now + '#' + jobId, jobId,
      fileName, fileType, contentType, sizeBytes, inputKey,
      status: 'pending', error: null, retryCount: 0, createdAt: now, updatedAt: now,
    }
    if (!await jobs.create(job)) throw new HttpError(409, 'CONFLICT', 'Please start a new upload.')
    // S3 presigning skips content-type unless it is explicitly marked signable.
    const uploadUrl = await getSignedUrl(signer, new PutObjectCommand({
      Bucket: config.UPLOADS_BUCKET, Key: inputKey, ContentType: contentType,
    }), { expiresIn, signableHeaders: new Set(['content-type']) })
    jobLogger(jobId).info('Created pending job')
    res.status(201).json({ jobId, uploadUrl, expiresIn })
  })

  api.get('/jobs', async (_req, res) => {
    const { Items } = await db.send(new QueryCommand({
      TableName: table, IndexName: 'gsi1', Limit: 50, ScanIndexForward: false,
      KeyConditionExpression: 'gsi1pk = :all', ExpressionAttributeValues: { ':all': 'JOBS' },
    }))
    res.json({ jobs: Items ?? [] })
  })

  api.param('id', (_req, res, next, id: string) => {
    if (!z.uuid().safeParse(id).success) return next(new HttpError(404, 'NOT_FOUND', 'Job not found.'))
    res.locals.jobId = id
    next()
  })
  async function readJob(id: string): Promise<Job> {
    // A consistent lookup sees a just-completed job even while the list index catches up.
    const { Item } = await db.send(new GetCommand({ TableName: table, Key: jobKey(id), ConsistentRead: true }))
    if (!Item) throw new HttpError(404, 'NOT_FOUND', 'Job not found.')
    return Item as Job
  }
  api.get('/jobs/:id', async (req, res) => res.json(await readJob(req.params.id)))
  api.get('/jobs/:id/download', async (req, res) => {
    const job = await readJob(req.params.id)
    if (job.status !== 'completed' || !job.outputKey) {
      throw new HttpError(409, 'NOT_READY', 'The output is not ready.')
    }
    const downloadUrl = await getSignedUrl(signer, new GetObjectCommand({
      Bucket: config.OUTPUTS_BUCKET, Key: job.outputKey, ResponseContentDisposition: 'attachment',
    }), { expiresIn })
    res.json({ downloadUrl })
  })
  api.post('/jobs/:id/retry', async (req, res) => {
    const jobId = req.params.id
    const job = await jobs.update(jobId, { status: 'pending' })
    if (!job) throw new HttpError(409, 'NOT_FAILED', 'Only failed jobs can be retried.')
    const message: JobMessage = {
      jobId, key: job.inputKey, fileType: job.fileType, bucket: config.UPLOADS_BUCKET,
    }
    try {
      await sqs.send(new SendMessageCommand({ QueueUrl: config.QUEUE_URL, MessageBody: JSON.stringify(message) }))
    } catch (error) {
      // Restore retry eligibility if SQS cannot accept the new message.
      await jobs.update(jobId, { status: 'failed', error: 'Could not queue the retry.' })
      throw error
    }
    res.status(202).json(job)
  })

  app.use(() => { throw new HttpError(404, 'NOT_FOUND', 'Route not found.') })
  const handleError: ErrorRequestHandler = (err: unknown, req, res, _next) => {
    const error = err instanceof HttpError ? err
      : err instanceof Error && 'status' in err && (err.status === 400 || err.status === 413)
        ? new HttpError(err.status, 'INVALID_BODY', 'Expected a small JSON request body.')
        : new HttpError(500, 'INTERNAL_ERROR', 'Could not complete the request.')
    if (error.status >= 500) req.log.error({
      jobId: res.locals.jobId, error: err instanceof Error ? err.name : 'UnknownError',
    }, 'Request failed')
    res.status(error.status).json({ error: { code: error.code, message: error.message } })
  }
  app.use(handleError)
  return { app, close() { db.destroy(); signer.destroy(); sqs.destroy() } }
}
