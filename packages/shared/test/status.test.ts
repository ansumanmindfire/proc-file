import { expect, it } from 'vitest'
import { jobKey, outputKey, type Job } from '../src/jobs'
import { createInput, updateInput, type Change } from '../src/status'

it('guards creation and uses deterministic keys', () => {
  const job: Job = {
    ...jobKey('id'), jobId: 'id', gsi1pk: 'JOBS', gsi1sk: 'time#id', status: 'pending',
    fileName: 'a.png', fileType: 'png', contentType: 'image/png', sizeBytes: 100,
    inputKey: 'uploads/id/a.png', retryCount: 0, error: null, createdAt: 'time', updatedAt: 'time',
  }
  expect(createInput('files', job).ConditionExpression).toBe('attribute_not_exists(pk)')
  expect(outputKey('id', 'png')).toBe('outputs/id/thumbnail.png')
  expect(outputKey('id', 'jpg')).toBe(outputKey('id', 'png'))
  expect(outputKey('id', 'pdf')).toBe('outputs/id/metadata.json')
})

it.each<[Change, string]>([
  [{ status: 'processing' }, '#s IN (:pending, :processing)'],
  [{ status: 'failed', error: 'bad input' }, '#s IN (:pending, :processing)'],
  [{ status: 'completed', result: { pageCount: 2 }, outputKey: 'out' }, '#s = :processing'],
  [{ status: 'pending' }, '#s = :failed'],
])('guards %o with %s', (change, condition) => {
  const input = updateInput('files', 'id', change)
  expect(input.Key).toEqual({ pk: 'FILE#id', sk: 'META' })
  expect(input.ConditionExpression).toBe(condition)
  expect(input.ExpressionAttributeValues?.[':next']).toBe(change.status)
  expect(input.UpdateExpression).toContain('updatedAt = :now')
  expect(input.ReturnValues).toBe('ALL_NEW')
})

it('clears the error and increments retry count in the same write', () => {
  const input = updateInput('files', 'id', { status: 'pending' })
  expect(input.UpdateExpression).toContain('retryCount = retryCount + :one')
  expect(input.ExpressionAttributeValues).toMatchObject({ ':one': 1, ':error': null })
})
