import { randomBytes } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { PDFDocument } from 'pdf-lib'
import sharp from 'sharp'

async function generate() {
  await mkdir('fixtures', { recursive: true })
  const image = sharp({
    create: { width: 800, height: 500, channels: 3, background: '#3a66cb' },
  }).composite([{ input: Buffer.from('<svg width="800" height="500"><circle cx="400" cy="250" r="160" fill="#8ce8be"/></svg>') }])
  await image.clone().png().toFile('fixtures/sample.png')
  await image.clone().jpeg().toFile('fixtures/sample.jpg')
  const pdf = await PDFDocument.create()
  pdf.setTitle('Three sample pages')
  pdf.setAuthor('Fileflow')
  pdf.setSubject('Local verification')
  for (let i = 1; i <= 3; i++) pdf.addPage().drawText('Sample page ' + i, { x: 70, y: 700 })
  await writeFile('fixtures/sample.pdf', await pdf.save())
  // A valid header reaches the worker, but random data has no PDF object structure.
  await writeFile('fixtures/broken.pdf', Buffer.concat([Buffer.from('%PDF-1.7\n'), randomBytes(256)]))
}

void generate()
