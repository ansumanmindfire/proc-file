import type { FileType, Result } from '@fileproc/shared'
import { PDFDocument } from 'pdf-lib'
import sharp from 'sharp'

interface Output {
  body: Buffer
  contentType: string
  result: Result
}

export async function transform(bytes: Uint8Array, type: FileType): Promise<Output> {
  if (type !== 'pdf') {
    const { data, info } = await sharp(bytes).resize({ width: 256 }).png().toBuffer({ resolveWithObject: true })
    return { body: data, contentType: 'image/png', result: { width: info.width, height: info.height } }
  }

  // By default pdf-lib updates the producer and modification date on load.
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false, throwOnInvalidObject: true })
  const pageCount = pdf.getPageCount()
  if (!pageCount) throw new Error('PDF has no readable pages')
  const metadata = {
    pageCount,
    title: pdf.getTitle() ?? null,
    author: pdf.getAuthor() ?? null,
    subject: pdf.getSubject() ?? null,
    creator: pdf.getCreator() ?? null,
    producer: pdf.getProducer() ?? null,
    creationDate: pdf.getCreationDate()?.toISOString() ?? null,
    modificationDate: pdf.getModificationDate()?.toISOString() ?? null,
  }
  return {
    body: Buffer.from(JSON.stringify(metadata, null, 2)),
    contentType: 'application/json',
    result: { pageCount },
  }
}
