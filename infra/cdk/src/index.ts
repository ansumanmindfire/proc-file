import { App, Tags } from 'aws-cdk-lib'
import { FileProcStack } from './file-proc-stack'

const app = new App()
const isLocal = String(app.node.tryGetContext('local')) === 'true'
const stack = new FileProcStack(app, 'FileProcStack', {
  env: { account: process.env.CDK_DEFAULT_ACCOUNT, region: process.env.CDK_DEFAULT_REGION },
  isLocal,
})
Tags.of(stack).add('Project', 'file-processing')
Tags.of(stack).add('Owner', app.node.getContext('owner'))
Tags.of(stack).add('Environment', isLocal ? 'local' : 'dev')
