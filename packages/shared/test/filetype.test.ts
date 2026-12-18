import { describe, expect, it } from 'vitest'
import { allowedType, detectType, extensionType, safeFileName } from '../src/filetype'

describe('magic bytes', () => {
  it.each([
    ['pdf', [0x25, 0x50, 0x44, 0x46]],
    ['jpg', [255, 216, 255]],
    ['png', [137, 80, 78, 71, 13, 10, 26, 10]],
  ] as const)('checks the complete %s prefix', (type, bytes) => {
    expect(detectType(Uint8Array.from([...bytes, 0]))).toBe(type)
    expect(detectType(Uint8Array.from(bytes.slice(0, -1)))).toBeUndefined()
    expect(detectType(Uint8Array.from([0, ...bytes]))).toBeUndefined()
  })
})

it('requires a supported final extension paired with the right MIME type', () => {
  expect(allowedType('summer.JpEg', 'image/jpeg')).toBe('jpg')
  expect(allowedType('summer.jpg', 'image/jpeg')).toBe('jpg')
  expect(allowedType('book.v2.PDF', 'application/pdf')).toBe('pdf')
  expect(allowedType('x.png', 'image/png')).toBe('png')
  expect(allowedType('x.png', 'image/jpeg')).toBeUndefined()
  expect(extensionType('x.jpg.exe')).toBeUndefined()
  expect(extensionType('png')).toBeUndefined()
  expect(extensionType('a.gif')).toBeUndefined()
  expect(safeFileName('../hello +world/é %.jpg')).toBe('.._hello__world____.jpg')
})
