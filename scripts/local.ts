import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { defaults, envPath, writeEnv } from './outputs-to-env'

const compose = ['compose', '-f', 'infra/local/docker-compose.yml']
function run(command: string, args: string[], cwd = '.', env = process.env) {
  const result = spawnSync(command, args, { cwd, env, stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
}

function cdk(...args: string[]) {
  // Isolate local commands from shell profiles and per-service AWS endpoint overrides.
  const host = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('AWS_')))
  const env = {
    ...host, ...defaults, AWS_DEFAULT_REGION: defaults.AWS_REGION,
    AWS_ENDPOINT_URL_S3: 'http://127.0.0.1:4566', AWS_S3_FORCE_PATH_STYLE: 'true',
    AWS_ENVAR_ALLOWLIST: 'AWS_REGION,AWS_DEFAULT_REGION,AWS_ACCESS_KEY_ID,AWS_SECRET_ACCESS_KEY,AWS_S3_FORCE_PATH_STYLE',
    CDK_DISABLE_VERSION_CHECK: '1',
  }
  run(process.execPath, [resolve('node_modules/aws-cdk-local/bin/cdklocal'), ...args, '-c', 'local=true'],
    'infra/cdk', env)
}

switch (process.argv[2]) {
  case 'up':
    // Only the emulator can start before CDK has generated resource names.
    run('docker', [...compose, 'up', '-d', '--wait', 'aws'])
    break
  case 'deploy':
    run(process.execPath, ['node_modules/typescript/bin/tsc', '-b', 'functions/validate', 'infra/cdk'])
    cdk('bootstrap')
    cdk('deploy', 'FileProcStack', '--require-approval', 'never', '--outputs-file', resolve('cdk-outputs.json'))
    break
  case 'env':
    writeEnv()
    run('docker', [...compose, '--env-file', envPath, 'up', '-d', '--build', '--wait'])
    break
  case 'smoke': {
    // The system32 Bash launcher on Windows runs WSL. Use Git Bash with the host Node install.
    const gitBash = resolve(process.env.ProgramFiles ?? '', 'Git/bin/bash.exe')
    run(process.platform === 'win32' && existsSync(gitBash) ? gitBash : 'bash', ['scripts/smoke.sh'])
    break
  }
  case 'down':
    run('docker', [...compose, 'stop', 'api', 'worker', 'web'])
    if (existsSync('cdk-outputs.json')) cdk('destroy', 'FileProcStack', '--force')
    run('docker', [...compose, 'down'])
    break
  default:
    throw new Error('Choose up, deploy, env, smoke or down')
}
