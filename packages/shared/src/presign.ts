import { S3Client } from '@aws-sdk/client-s3'

// The browser must use the signed hostname verbatim, even outside the Compose network.
export const presignClient = () => new S3Client({
  region: process.env.AWS_REGION,
  endpoint: process.env.S3_PUBLIC_ENDPOINT,
  forcePathStyle: Boolean(process.env.AWS_ENDPOINT_URL),
  // The browser supplies the body later. Signing a checksum for an empty body would break PUT.
  requestChecksumCalculation: 'WHEN_REQUIRED',
})
