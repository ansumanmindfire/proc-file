import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { parseEnv } from 'node:util'
import { HeadObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { GetQueueAttributesCommand, SQSClient } from '@aws-sdk/client-sqs'
import { CloudWatchLogsClient, FilterLogEventsCommand } from '@aws-sdk/client-cloudwatch-logs'
import { type Job } from '@fileproc/shared'
import { checkDashboard, retryFromDashboard } from './browser'

const env = parseEnv(readFileSync('infra/local/.env.local', 'utf8'))
const stack = JSON.parse(readFileSync('cdk-outputs.json', 'utf8')).FileProcStack
const endpoint = 'http://localhost:4566'
const api = 'http://localhost:3000/api'
const options = {
  endpoint, region: env.AWS_REGION,
  credentials: { accessKeyId: env.AWS_ACCESS_KEY_ID!, secretAccessKey: env.AWS_SECRET_ACCESS_KEY! },
}
const s3 = new S3Client({ ...options, forcePathStyle: true })
const logs = new CloudWatchLogsClient(options)
const sqs = new SQSClient({ ...options, useQueueUrlAsEndpoint: false })
const compose = (...args: string[]) => execFileSync('docker',
  ['compose', '-f', 'infra/local/docker-compose.yml', ...args], { encoding: 'utf8' })

async function request(path: string, status: number, body?: object) {
  const response = await fetch(api + path, body && {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  assert.equal(response.status, status, path + ' returned ' + response.status)
  return response.json()
}

async function waitFor(label: string, test: () => Promise<boolean>, timeout = 145_000) {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    if (await test()) return
    await delay(2000)
  }
  throw new Error('Timed out waiting for ' + label)
}

async function upload(file: string, mime: string, bytes = readFileSync('fixtures/' + file)): Promise<string> {
  const { jobId, uploadUrl, expiresIn } = await request('/uploads', 201, {
    fileName: file, contentType: mime, sizeBytes: bytes.length,
  })
  const url = new URL(uploadUrl)
  assert.equal(url.origin, endpoint)
  assert.equal(expiresIn, 300)
  assert.equal(url.searchParams.get('X-Amz-Expires'), '300')
  assert(url.searchParams.get('X-Amz-SignedHeaders')?.split(';').includes('content-type'))
  const response = await fetch(url, { method: 'PUT', body: new Uint8Array(bytes), headers: { 'Content-Type': mime } })
  assert(response.ok, 'S3 PUT failed for ' + jobId)
  const job: Job = await request('/jobs/' + jobId, 200)
  const object = await s3.send(new HeadObjectCommand({ Bucket: env.UPLOADS_BUCKET, Key: job.inputKey }))
  assert.equal(object.ContentLength, bytes.length)
  console.log(JSON.stringify({ service: 'smoke', jobId, msg: 'Verified direct upload', file }))
  return jobId
}

async function count(queueUrl: string): Promise<number> {
  const { Attributes } = await sqs.send(new GetQueueAttributesCommand({
    QueueUrl: queueUrl, AttributeNames: ['ApproximateNumberOfMessages'],
  }))
  return Number(Attributes?.ApproximateNumberOfMessages)
}

async function messages(queueUrl: string, jobId: string) {
  // Floci's read-only inspection does not increment receive counts or change visibility.
  const url = new URL('/_aws/sqs/messages', endpoint)
  url.searchParams.set('QueueUrl', queueUrl)
  const response = await fetch(url, { headers: { 'x-amz-region': env.AWS_REGION! } })
  assert(response.ok, 'Queue inspection failed with ' + response.status)
  const data: { messages: { Body: string }[] } = await response.json()
  return data.messages.filter(m => JSON.parse(m.Body).jobId === jobId).length
}

async function verifyEvent() {
  compose('stop', 'worker')
  try {
    const id = await upload('sample.png', 'image/png')
    const job: Job = await request('/jobs/' + id, 200)
    assert.equal(job.status, 'pending')
    await request('/jobs/' + id + '/download', 409)
    await request('/jobs/' + id + '/retry', 409, {})
    await waitFor('Lambda to enqueue ' + id, async () => await messages(stack.QueueUrl, id) > 0, 90_000)
    await waitFor('Lambda log for ' + id, async () => {
      const result = await logs.send(new FilterLogEventsCommand({
        logGroupName: stack.ValidateLogGroup, filterPattern: '"' + id + '"',
      }))
      return !!result.events?.some(event => event.message?.includes(id) && event.message.includes('Queued upload'))
    }, 30_000)
    assert.equal(await messages(stack.QueueUrl, id), 1)
    return id
  } finally {
    compose('start', 'worker')
  }
}

async function checkFailure() {
  const before = await count(stack.DlqUrl)
  const jobId = await upload('broken.pdf', 'application/pdf')
  const path = '/jobs/' + jobId
  for (const retryCount of [0, 1]) {
    await waitFor('processing status for ' + jobId, async () => (await request(path, 200)).status === 'processing')
    await waitFor('failed status for ' + jobId, async () => {
      const job: Job = await request(path, 200)
      return job.status === 'failed' && job.retryCount === retryCount && !!job.error
    })
    await waitFor('DLQ redrive for ' + jobId, async () =>
      await count(stack.DlqUrl) >= before + retryCount + 1 && await messages(stack.DlqUrl, jobId) === retryCount + 1)
    const attempts = compose('logs', '--no-log-prefix', 'worker').split(/\r?\n/)
      .filter(line => line.includes(jobId) && line.includes('Attempt failed'))
      .map(line => JSON.parse(line).attempt)
    assert.deepEqual(attempts, retryCount ? [1, 2, 3, 1, 2, 3] : [1, 2, 3])
    console.log(JSON.stringify({ service: 'smoke', jobId, retryCount, msg: 'Verified three failures and DLQ delivery' }))
    if (!retryCount) {
      const retried = await retryFromDashboard(jobId)
      assert.equal(retried.status, 'pending')
      assert.equal(retried.retryCount, 1)
      assert.equal(retried.error, null)
    }
  }
}

async function smoke() {
  await request('/uploads', 400, { fileName: 'fake.pdf', sizeBytes: 4, contentType: 'image/png' })
  const id = await verifyEvent()
  await waitFor('thumbnail completion', async () => (await request('/jobs/' + id, 200)).status === 'completed')
  const invalid = await upload('invalid.jpg', 'image/jpeg', Buffer.from('not a jpeg'))
  await waitFor('signature rejection', async () => (await request('/jobs/' + invalid, 200)).status === 'failed')
  assert.equal(await messages(stack.QueueUrl, invalid), 0)
  await checkDashboard()
  await checkFailure()
  console.log('Local smoke test passed')
}

smoke().catch(error => {
  console.error(error instanceof Error ? error.message : 'Smoke test failed')
  process.exitCode = 1
}).finally(() => { sqs.destroy(); s3.destroy(); logs.destroy() })
