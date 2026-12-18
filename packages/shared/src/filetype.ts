import type { FileType } from './jobs'

export const mimeTypes = { png: 'image/png', jpg: 'image/jpeg', pdf: 'application/pdf' } as const
export const defaultMaxUploadBytes = 10 * 1024 * 1024

export function extensionType(name: string): FileType | undefined {
  const ext = /\.([^.]+)$/.exec(name)?.[1]?.toLowerCase()
  if (ext === 'jpeg') return 'jpg'
  if (ext === 'jpg' || ext === 'pdf' || ext === 'png') return ext
}

export function allowedType(name: string, mime: string) {
  const type = extensionType(name)
  return type && mimeTypes[type] === mime ? type : undefined
}

export function detectType(bytes: Uint8Array): FileType | undefined {
  const starts = (...header: number[]) => header.every((byte, i) => bytes[i] === byte)
  if (starts(0x25, 0x50, 0x44, 0x46)) return 'pdf'
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'png'
  if (starts(0xff, 0xd8, 0xff)) return 'jpg'
}

export function safeFileName(name: string) {
  return name.replace(/[^A-Za-z0-9._-]/g, '_')
}
