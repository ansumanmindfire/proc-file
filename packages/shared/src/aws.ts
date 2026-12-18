import { S3Client } from '@aws-sdk/client-s3'
import { SQSClient } from '@aws-sdk/client-sqs'
import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb'
import { SecretsManagerClient } from '@aws-sdk/client-secrets-manager'

// SDK v3 automatically reads AWS_ENDPOINT_URL. Floci uses /bucket/key instead of bucket subdomains.
export const s3Client = () => new S3Client({
  region: process.env.AWS_REGION, forcePathStyle: Boolean(process.env.AWS_ENDPOINT_URL),
})
export const sqsClient = () => new SQSClient({ region: process.env.AWS_REGION })
export const dbClient = () => DynamoDBDocumentClient.from(new DynamoDBClient({ region: process.env.AWS_REGION }))
export const secretsClient = () => new SecretsManagerClient({ region: process.env.AWS_REGION })
