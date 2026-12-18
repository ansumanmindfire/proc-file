import { readFileSync, writeFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { z } from 'zod'

export const defaults = parseEnv(readFileSync('infra/local/.env.example', 'utf8'))
export const envPath = 'infra/local/.env.local'
const name = z.string().min(1).regex(/^[^\s#]+$/)
const outputs = z.object({
  UploadsBucket: name, OutputsBucket: name, TableName: name, QueueUrl: z.url(),
  AppConfig: name, MaxUploadBytes: z.coerce.number().int().positive(),
})

export function writeEnv() {
  const json = JSON.parse(readFileSync('cdk-outputs.json', 'utf8'))
  const stack = outputs.parse(json.FileProcStack)
  // Keep the queue path, but use the same internal HTTP origin as the Compose SDK clients.
  const queue = new URL(stack.QueueUrl)
  const internalQueue = new URL(queue.pathname, 'http://aws:4566')
  const env = {
    ...defaults,
    UPLOADS_BUCKET: stack.UploadsBucket, OUTPUTS_BUCKET: stack.OutputsBucket,
    TABLE_NAME: stack.TableName, QUEUE_URL: internalQueue.href, APP_CONFIG: stack.AppConfig,
    MAX_UPLOAD_BYTES: stack.MaxUploadBytes,
  }
  writeFileSync(envPath, Object.entries(env).map(([k, v]) => k + '=' + v + '\n').join(''), { mode: 0o600 })
  console.log('Generated ' + envPath)
}

if (require.main === module) writeEnv()
