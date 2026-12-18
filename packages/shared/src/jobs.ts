import { z } from 'zod'

export const fileTypeSchema = z.enum(['pdf', 'png', 'jpg'])
export type FileType = z.infer<typeof fileTypeSchema>
export type JobStatus = 'pending' | 'processing' | 'completed' | 'failed'
export type Result = { pageCount: number } | { width: number; height: number }

export const messageSchema = z.object({
  jobId: z.uuid(), bucket: z.string().min(1), key: z.string().min(1), fileType: fileTypeSchema,
})
export type JobMessage = z.infer<typeof messageSchema>

export interface Job {
  pk: string
  sk: 'META'
  gsi1pk: 'JOBS'
  gsi1sk: string
  jobId: string
  status: JobStatus
  fileName: string
  fileType: FileType
  contentType: string
  sizeBytes: number
  inputKey: string
  outputKey?: string
  result?: Result
  error: string | null
  retryCount: number
  createdAt: string
  updatedAt: string
}

export const jobKey = (jobId: string) => ({ pk: 'FILE#' + jobId, sk: 'META' as const })
export const outputKey = (jobId: string, type: FileType) =>
  `outputs/${jobId}/${type === 'pdf' ? 'metadata.json' : 'thumbnail.png'}`
