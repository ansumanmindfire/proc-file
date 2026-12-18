import { resolve } from 'node:path'
import {
  CfnOutput, Duration, RemovalPolicy, Stack, type StackProps,
  aws_dynamodb as dynamodb, aws_events as events, aws_events_targets as targets,
  aws_lambda as lambda, aws_lambda_nodejs as nodejs, aws_logs as logs, aws_s3 as s3,
  aws_secretsmanager as secrets, aws_sqs as sqs,
} from 'aws-cdk-lib'
import type { Construct } from 'constructs'

export class FileProcStack extends Stack {
  constructor(scope: Construct, id: string, props: StackProps & { isLocal: boolean }) {
    super(scope, id, props)
    const { isLocal } = props
    const removalPolicy = RemovalPolicy.DESTROY
    const maxUploadBytes = String(this.node.getContext('maxUploadBytes'))
    const origin = this.node.tryGetContext(isLocal ? 'localOrigin' : 'webOrigin')
    const bucketProps: s3.BucketProps = {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      lifecycleRules: [{ expiration: Duration.days(7) }],
      // S3 refuses to remove non-empty buckets during stack deletion.
      removalPolicy, autoDeleteObjects: true,
    }
    const uploads = new s3.Bucket(this, 'Uploads', {
      ...bucketProps, eventBridgeEnabled: true,
      cors: origin ? [{
        allowedOrigins: [origin], allowedMethods: [s3.HttpMethods.PUT],
        allowedHeaders: ['*'], exposedHeaders: ['ETag'],
      }] : undefined,
    })
    const outputs = new s3.Bucket(this, 'Outputs', bucketProps)

    const key = (name: string) => ({ name, type: dynamodb.AttributeType.STRING })
    const table = new dynamodb.Table(this, 'Jobs', {
      partitionKey: key('pk'), sortKey: key('sk'),
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST, removalPolicy,
    })
    // The index orders recent jobs across all IDs without scanning the table.
    table.addGlobalSecondaryIndex({ indexName: 'gsi1', partitionKey: key('gsi1pk'), sortKey: key('gsi1sk') })
    const dlq = new sqs.Queue(this, 'DeadLetters', { retentionPeriod: Duration.days(14), removalPolicy })
    const queue = new sqs.Queue(this, 'JobQueue', {
      // After this interval SQS can deliver an unacknowledged message again.
      visibilityTimeout: Duration.seconds(Number(this.node.getContext(isLocal ? 'localVisibilitySeconds' : 'visibilitySeconds'))),
      deadLetterQueue: { queue: dlq, maxReceiveCount: 3 }, removalPolicy,
    })
    const secret = new secrets.Secret(this, 'ConfigurationSecret', {
      secretName: 'APP_CONFIG', removalPolicy,
      // Generate the placeholder value in Secrets Manager so it never enters the template.
      generateSecretString: { secretStringTemplate: '{}', generateStringKey: 'placeholder' },
    })
    const repo = resolve(__dirname, '../../..')
    const logGroup = new logs.LogGroup(this, 'ValidationLogs', {
      retention: logs.RetentionDays.ONE_WEEK, removalPolicy,
    })
    const validate = new nodejs.NodejsFunction(this, 'Validate', {
      entry: resolve(repo, 'functions/validate/src/index.ts'),
      depsLockFilePath: resolve(repo, 'package-lock.json'),
      runtime: lambda.Runtime.NODEJS_22_X, memorySize: 256,
      timeout: Duration.seconds(30), handler: 'handler', logGroup,
      // Bundle the same SDK version locally and in AWS instead of relying on the runtime's copy.
      bundling: { bundleAwsSDK: true, minify: true },
      environment: {
        TABLE_NAME: table.tableName, QUEUE_URL: queue.queueUrl, MAX_UPLOAD_BYTES: maxUploadBytes,
      },
    })
    uploads.grantRead(validate)
    queue.grantSendMessages(validate)
    table.grantWriteData(validate)
    new events.Rule(this, 'ObjectCreated', {
      eventPattern: {
        source: ['aws.s3'], detailType: ['Object Created'],
        detail: { bucket: { name: [uploads.bucketName] }, object: { key: [{ prefix: 'uploads/' }] } },
      },
      targets: [new targets.LambdaFunction(validate)],
    })

    const values = {
      UploadsBucket: uploads.bucketName, UploadsArn: uploads.bucketArn,
      OutputsBucket: outputs.bucketName, OutputsArn: outputs.bucketArn,
      TableName: table.tableName, TableArn: table.tableArn,
      QueueUrl: queue.queueUrl, QueueArn: queue.queueArn, QueueName: queue.queueName,
      DlqUrl: dlq.queueUrl, DlqArn: dlq.queueArn, DlqName: dlq.queueName,
      AppConfig: secret.secretArn, MaxUploadBytes: maxUploadBytes,
      ValidateName: validate.functionName, ValidateArn: validate.functionArn,
      ValidateLogGroup: logGroup.logGroupName,
    }
    for (const [name, value] of Object.entries(values)) new CfnOutput(this, name, { value })
    if (!isLocal) {
      // Day 2: VPC, endpoints, ECR, ECS task roles/services, ALB, CloudFront and CloudWatch alarms.
    }
  }
}
