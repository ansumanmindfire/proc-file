import { GetSecretValueCommand } from '@aws-sdk/client-secrets-manager'
import { createLogger, loadConfig, secretsClient } from '@fileproc/shared'
import { z } from 'zod'
import { createApp } from './app'

const config = loadConfig('api')
const logs = createLogger('api')

async function start() {
  const secrets = secretsClient()
  const { SecretString } = await secrets.send(new GetSecretValueCommand({ SecretId: config.APP_CONFIG }))
  const settings = z.record(z.string(), z.unknown()).parse(JSON.parse(SecretString ?? 'null'))
  logs.logger.info({ keys: Object.keys(settings) }, 'Loaded app configuration')
  secrets.destroy()

  const { app, close } = createApp(config, logs)
  const server = app.listen(config.PORT, () => logs.logger.info({ port: config.PORT }, 'Listening'))
  function shutdown() {
    server.close(() => {
      close()
      logs.logger.info('API stopped')
    })
  }
  process.once('SIGTERM', shutdown)
  process.once('SIGINT', shutdown)
}

start().catch(error => {
  logs.logger.fatal({ error: error instanceof Error ? error.name : 'UnknownError' }, 'Could not load APP_CONFIG or start API')
  process.exitCode = 1
})
