import pino from 'pino'

export function createLogger(service: string) {
  const logger = pino({ base: { service }, level: process.env.LOG_LEVEL ?? 'info' })
  return { logger, jobLogger: (jobId: string) => logger.child({ jobId }) }
}
