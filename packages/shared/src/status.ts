import { PutCommand, UpdateCommand, type DynamoDBDocumentClient, type UpdateCommandInput } from '@aws-sdk/lib-dynamodb'
import type { Logger } from 'pino'
import { jobKey, type Job, type JobStatus, type Result } from './jobs'

export const transitions = {
  processing: ['pending', 'processing'],
  completed: ['processing'],
  failed: ['pending', 'processing'],
  pending: ['failed'],
} as const satisfies Record<JobStatus, readonly JobStatus[]>

export type Change =
  | { status: 'processing' }
  | { status: 'completed'; outputKey: string; result: Result }
  | { status: 'failed'; error: string }
  | { status: 'pending' }

export function createInput(table: string, job: Job) {
  return { TableName: table, Item: job, ConditionExpression: 'attribute_not_exists(pk)' }
}

export function updateInput(table: string, jobId: string, change: Change): UpdateCommandInput {
  const from: readonly JobStatus[] = transitions[change.status]
  const values: Record<string, unknown> = { ':next': change.status, ':now': new Date().toISOString() }
  const tokens = from.map(status => {
    values[':' + status] = status
    return ':' + status
  })
  const names: Record<string, string> = { '#s': 'status' }
  const fields = ['#s = :next', 'updatedAt = :now']
  if (change.status === 'completed') {
    fields.push('outputKey = :key', '#result = :result')
    names['#result'] = 'result'
    values[':key'] = change.outputKey
    values[':result'] = change.result
  } else if (change.status === 'failed' || change.status === 'pending') {
    names['#error'] = 'error'
    fields.push('#error = :error')
    values[':error'] = change.status === 'failed' ? change.error : null
    if (change.status === 'pending') {
      fields.push('retryCount = retryCount + :one')
      values[':one'] = 1
    }
  }
  return {
    TableName: table, Key: jobKey(jobId),
    // Check and write atomically so concurrent deliveries cannot undo a terminal state.
    ConditionExpression: tokens.length === 1 ? '#s = ' + tokens[0] : '#s IN (' + tokens.join(', ') + ')',
    UpdateExpression: 'SET ' + fields.join(', '),
    ExpressionAttributeNames: names, ExpressionAttributeValues: values, ReturnValues: 'ALL_NEW',
  }
}

export function jobStore(db: DynamoDBDocumentClient, table: string, logger: Logger) {
  function conflict(error: unknown, jobId: string, transition: string) {
    if (!(error instanceof Error) || error.name !== 'ConditionalCheckFailedException') throw error
    logger.warn({ jobId, transition }, 'Skipped conflicting job transition')
  }
  return {
    async create(job: Job) {
      try {
        await db.send(new PutCommand(createInput(table, job)))
        return true
      } catch (error) {
        conflict(error, job.jobId, 'create -> pending')
        return false
      }
    },
    async update(jobId: string, change: Change): Promise<Job | undefined> {
      try {
        const result = await db.send(new UpdateCommand(updateInput(table, jobId, change)))
        return result.Attributes as Job
      } catch (error) {
        conflict(error, jobId, transitions[change.status].join('|') + ' -> ' + change.status)
      }
    },
  }
}
