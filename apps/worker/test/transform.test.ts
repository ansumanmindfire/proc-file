import { PDFDocument } from 'pdf-lib'
import sharp from 'sharp'
import { expect, it } from 'vitest'
import { transform } from '../src/transform'

it.each(['png', 'jpg'] as const)('creates a proportional PNG thumbnail from %s', async type => {
  const image = sharp({ create: { width: 512, height: 320, channels: 3, background: '#127867' } })
  const bytes = await (type === 'png' ? image.png() : image.jpeg()).toBuffer()
  const output = await transform(bytes, type)
  expect(output.contentType).toBe('image/png')
  expect(output.result).toEqual({ width: 256, height: 160 })
  expect(await sharp(output.body).metadata()).toMatchObject({ format: 'png', ...output.result })
})

it('extracts the original PDF metadata and includes missing fields as null', async () => {
  const pdf = await PDFDocument.create()
  pdf.addPage()
  pdf.addPage()
  pdf.setTitle('Report')
  pdf.setAuthor('Research team')
  pdf.setCreator('Writer')
  pdf.setProducer('Exporter')
  const created = '2024-02-01T09:00:00.000Z'
  const modified = '2024-02-02T11:00:00.000Z'
  pdf.setCreationDate(new Date(created))
  pdf.setModificationDate(new Date(modified))

  const output = await transform(await pdf.save(), 'pdf')
  expect(output.contentType).toBe('application/json')
  expect(output.result).toEqual({ pageCount: 2 })
  expect(JSON.parse(output.body.toString())).toEqual({
    pageCount: 2, title: 'Report', author: 'Research team', creator: 'Writer', producer: 'Exporter',
    subject: null, creationDate: created, modificationDate: modified,
  })
})

it('rejects a corrupt PDF even with a valid signature', async () => {
  await expect(transform(Buffer.from('%PDF-1.7\ncorrupted data'), 'pdf')).rejects.toThrow()
})

it('rejects an empty PDF document', async () => {
  const empty = await PDFDocument.create()
  const bytes = await empty.save({ addDefaultPage: false })
  await expect(transform(bytes, 'pdf')).rejects.toThrow('no readable pages')
})
