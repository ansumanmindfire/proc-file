import { z } from 'zod'
import { defaultMaxUploadBytes } from './filetype'

const required = z.string().trim().min(1)
const url = z.url({ protocol: /^https?$/ })
const maxBytes = z.coerce.number().int().positive().default(defaultMaxUploadBytes)
const common = z.object({
  AWS_REGION: required,
  AWS_ENDPOINT_URL: url.optional(),
  TABLE_NAME: required,
  QUEUE_URL: url,
  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal']).default('info'),
})
const schemas = {
  api: common.extend({
    UPLOADS_BUCKET: required, OUTPUTS_BUCKET: required, APP_CONFIG: required,
    S3_PUBLIC_ENDPOINT: url.optional(), MAX_UPLOAD_BYTES: maxBytes,
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  }),
  worker: common.extend({ MAX_UPLOAD_BYTES: maxBytes, OUTPUTS_BUCKET: required, UPLOADS_BUCKET: required }),
  validate: common.extend({ MAX_UPLOAD_BYTES: maxBytes }),
}

function invalid(error: z.ZodError): never {
  // Report field names without exposing credential values or URLs.
  throw new Error('Invalid or missing environment variables: ' +
    error.issues.map(issue => issue.path.join('.')).join(', '))
}

export function loadConfig<S extends keyof typeof schemas>(service: S): z.output<(typeof schemas)[S]> {
  if (process.env.AWS_ENDPOINT_URL) {
    // On AWS the SDK uses the task or Lambda execution role instead.
    const credentials = z.object({ AWS_ACCESS_KEY_ID: required, AWS_SECRET_ACCESS_KEY: required }).safeParse(process.env)
    if (!credentials.success) invalid(credentials.error)
  }
  const result = schemas[service].safeParse(process.env)
  if (!result.success) invalid(result.error)
  return result.data as z.output<(typeof schemas)[S]>
}
