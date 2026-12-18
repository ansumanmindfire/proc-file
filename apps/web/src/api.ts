import type { Job } from '@fileproc/shared'

const maxBytes = Number(import.meta.env.VITE_MAX_UPLOAD_BYTES ?? 10 * 1024 * 1024)
if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) {
  throw new Error('VITE_MAX_UPLOAD_BYTES must be a positive integer')
}

export function fileSize(bytes: number) {
  if (bytes < 1024) return bytes + ' B'
  const mb = bytes >= 1024 * 1024
  const value = bytes / (mb ? 1024 * 1024 : 1024)
  return Number(value.toFixed(2)) + (mb ? ' MB' : ' KB')
}

export const maxSize = fileSize(maxBytes)

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch('/api' + path, options)
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    throw new Error(body?.error?.message ?? 'Could not reach the service. Please try again.')
  }
  return response.json()
}

export const listJobs = (signal: AbortSignal) => request<{ jobs: Job[] }>('/jobs', { signal })
export const retry = (id: string) => request<Job>(`/jobs/${id}/retry`, { method: 'POST' })

export async function download(id: string) {
  const { downloadUrl } = await request<{ downloadUrl: string }>(`/jobs/${id}/download`)
  // S3 serves the attachment directly. Fetching it in JavaScript would require extra CORS rules.
  const link = document.createElement('a')
  link.href = downloadUrl
  link.click()
}

export async function upload(file: File) {
  const types: Record<string, string> = {
    pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
  }
  const extension = /\.([a-z]+)$/i.exec(file.name)?.[1]?.toLowerCase()
  if (!extension || types[extension] !== file.type) throw new Error('Choose a PDF, PNG or JPG file.')
  if (!file.size) throw new Error('This file is empty. Choose another file.')
  if (file.size > maxBytes) throw new Error(`Choose a file of ${maxSize} or less.`)

  const { uploadUrl } = await request<{ uploadUrl: string }>('/uploads', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileName: file.name, contentType: file.type, sizeBytes: file.size }),
  })
  // S3 verifies the exact content type used to sign the upload.
  const result = await fetch(uploadUrl, {
    method: 'PUT', body: file, headers: { 'Content-Type': file.type },
  }).catch(() => null)
  if (!result?.ok) throw new Error('The file did not reach storage. Please upload it again.')
}
