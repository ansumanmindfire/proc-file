# Fileflow

Upload a PNG, JPG or PDF and follow the job in a React dashboard. Images become 256-pixel-wide PNG thumbnails. PDFs produce JSON with a page count and document metadata. The API accepts JSON only. Your browser transfers the file directly to private S3 storage using a five-minute signed URL.

## Run locally

Use Node.js 22.12+ with npm 10, Docker Desktop in Linux container mode or Docker Engine with Compose v2.24+, and Bash (Git Bash on Windows). The browser smoke test uses an installed Chrome or Edge. Docker needs the Linux socket to launch Floci's Lambda containers. Run this on a trusted development machine. Ports 4566, 3000 and 5173 must be free.

From the repository root, run these commands in order.

```sh
npm ci
npm run build
npm test
npm run lint
npm run local:up
npm run local:deploy
npm run local:env
npm run fixtures
```

Open [the dashboard](http://localhost:5173). Use `localhost` because that exact origin is in the upload bucket's CORS rule. Choose a file from `fixtures/`. After processing, click **Download**. Try `broken.pdf` to watch the retry path. The dashboard refreshes every three seconds, so a small file can finish between polls.

- **local:up** starts Floci alone and waits for it to become healthy. This works before any generated files exist.
- **local:deploy** compiles the validation function and stack, runs `cdklocal bootstrap` and deploys `FileProcStack` with `-c local=true`. The resulting `cdk-outputs.json` stays on the host.
- **local:env** writes `infra/local/.env.local` from those outputs, builds the three application images and starts them. Rerun after application changes. Redeploy first for changes to CDK, shared Lambda dependencies or validation.
- **local:smoke** runs `scripts/smoke.sh` from the project root. It regenerates the fixtures, briefly stops the worker to check event delivery, restarts it, drives the browser and checks DLQ redrive and manual retry. Run on an idle local stack. Allow several minutes. It leaves the sample jobs in place and a screenshot under `.tmp/`.
- **local:down** stops the applications, destroys the local CDK stack and removes the Compose containers. This deletes local jobs and files. The bootstrap stack is separate and disappears with Floci's in-memory state.

```sh
npm run local:smoke
```

The default browser channel is `chrome`. Set `BROWSER_CHANNEL` to `msedge` for Edge. When finished with the local data, run the teardown.

```sh
npm run local:down
```

## Inspect the local resources

The repo installs `cdklocal` with npm. For manual inspection, these optional PowerShell commands use Python 3 and install `awslocal` into an ignored virtual environment. Run the checks after deployment and before teardown. Use a separate shell so local credentials stay out of your AWS session.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install 'awscli-local[ver1]' --disable-pip-version-check --quiet
$env:Path = (Resolve-Path '.venv\Scripts').Path + ';' + $env:Path
$env:AWS_DEFAULT_REGION = 'ap-south-1'
$env:AWS_REGION = 'ap-south-1'
$env:AWS_ENDPOINT_URL = 'http://localhost:4566'
$env:AWS_ACCESS_KEY_ID = 'test'
$env:AWS_SECRET_ACCESS_KEY = 'test'
awslocal s3 ls
awslocal sqs list-queues
awslocal dynamodb list-tables
$outputs = (Get-Content -Raw cdk-outputs.json | ConvertFrom-Json).FileProcStack
awslocal sqs get-queue-attributes --queue-url $outputs.DlqUrl --attribute-names ApproximateNumberOfMessages
```

For one upload, match the `jobId` from the API response against the API and worker JSON logs in Docker Desktop and the validation log group named by `ValidateLogGroup` in `cdk-outputs.json`. The local API exposes liveness at [GET /health](http://localhost:3000/health) and recent jobs at [GET /api/jobs](http://localhost:3000/api/jobs). Keep this learning stack on a trusted network. It has no end-user authentication.

## Where the file goes

```mermaid
flowchart LR
  Browser -->|/api| API[Express API]
  API -->|job records| DB[(DynamoDB)]
  API -->|startup| SM[Secrets Manager]
  Browser -->|signed PUT| In[S3 uploads]
  In -->|Object Created| EB[EventBridge]
  EB --> Check[Validation Lambda]
  Check -->|reject| DB
  Check -->|valid| Q[SQS]
  API -->|manual retry| Q
  Q -->|poll| Worker
  Q -->|3 unsuccessful receives| DLQ
  In -->|read| Worker
  Worker -->|status and summary| DB
  Worker --> Out[S3 outputs]
  Out -->|signed download| Browser
```

The API writes `pending` before issuing the PUT. Lambda checks the actual size, extension and first eight bytes. Invalid files become `failed` immediately. A corrupt PDF with a valid header reaches the worker and exercises SQS retries. Each local receive hides the message for 30 seconds. The worker records failure on the third unsuccessful receive. The DLQ count can lag the failed badge until SQS redrives the message. **Retry** reuses the original object and increments the retry count. It cannot repair a damaged file.

Conditional writes protect terminal states. A redelivery can resume `processing`, and a completed job is acknowledged without processing again. Output keys are deterministic. The dashboard queries the newest 50 rows via `gsi1`, which is eventually consistent. A direct job lookup is strongly consistent. Both buckets expire objects after seven days, so older job records can outlive downloads. An abandoned PUT leaves a pending record.

## Configuration

Local values come from [the template](infra/local/.env.example), Compose and CDK outputs. Do not commit generated environment files or signed links. The API logs secret key names only. The SDK reads `AWS_ENDPOINT_URL` automatically. Setting it also enables path-style S3 access. Production uses the normal AWS endpoint and execution role credential chain. The browser must reach the exact hostname in its signature, so the API uses a second S3 client for signing.

| Variable | Local | AWS |
| --- | --- | --- |
| `AWS_REGION` | `ap-south-1` | Deployment region |
| `AWS_ENDPOINT_URL` | Host `http://localhost:4566`, API and worker `http://aws:4566`, Lambda supplied by Floci | Unset |
| `S3_PUBLIC_ENDPOINT` | `http://localhost:4566` for signing | Unset |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | Both `test` | Supplied by execution roles |
| `UPLOADS_BUCKET`, `OUTPUTS_BUCKET` | CDK bucket names | Task configuration |
| `TABLE_NAME` | CDK jobs table name | Task and Lambda configuration |
| `QUEUE_URL` | CDK job queue URL | Task and Lambda configuration |
| `APP_CONFIG` | Secrets Manager identifier from CDK | Secret identifier for the API |
| `MAX_UPLOAD_BYTES` | 10485760 from CDK context | Same setting for validation, API and worker |
| `PORT` | API port 3000 | API target port |
| `LOG_LEVEL` | `info` | Pino level, defaults to `info` |
| `API_PROXY_TARGET` | Vite forwards `/api` to `http://api:3000` | Unset behind CloudFront |
| `VITE_MAX_UPLOAD_BYTES` | Public Vite size check from `MAX_UPLOAD_BYTES` | Set at frontend build time |

[CDK context](infra/cdk/cdk.json) sets the owner tag, local browser origin, upload limit and visibility timeouts. Set `webOrigin` to the deployed site origin for Day 2. The nonlocal timeout is 300 seconds. No production deployment is included.

## Day 2

Add the VPC and endpoints, ECR, separate least-privilege task roles and Fargate services, ALB, CloudFront, log groups and alarms. Verify IAM in AWS, trace a job by `jobId` across services, demonstrate a DLQ alarm, and test deployment and teardown in the target account. See [local compatibility notes](docs/compatibility.md).
