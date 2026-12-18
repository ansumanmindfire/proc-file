# AWS file processing assignment: 2-day learning plan

Dec 16, 2026 · @Ansuman Panda

## How to use this plan

The plan gets every "done when" criterion working by Friday, December 18, in about 2.5 working days. Wednesday builds the whole flow locally against Floci. Thursday deploys it to AWS with CDK and proves the DLQ alarm and the jobId trace. Friday morning is buffer and write-up.

- **Part A (sections up to the traceability checklist)** is everything the assignment needs. Learn each concept just before the block that uses it, not all up front.
- **Part B** is the rest of the learning guide. Skip it until you have submitted.
- **Every block ends with a checkpoint** you can see working. Don't move on until it passes; bugs compound across layers.
- **If you fall behind,** cut polish (UI styling, SNS email on alarms, the AWS Emulator second check). Never cut a requirement from the traceability checklist.

Assumptions: you are new to AWS, know Docker basics and some TypeScript, and use the `ap-south-1` (Mumbai) Region from the guide. Change the Region if your team uses another.

Floci, MiniStack and the AWS Emulator are newer than my knowledge, and I couldn't look them up. Use their own docs for exact commands and flags; everything else here is standard AWS, CDK v2 and SDK v3.

## Architecture at a glance

*Diagram: One upload flows through two Fargate services and one Lambda (target architecture · 2 Fargate services, 1 Lambda)*

The API only hands out presigned URLs and reads job status; file bytes go straight between the browser and S3. Downloads are a presigned GET on the outputs bucket, and the dashboard polls `/api/jobs` for status.

## Part A: concepts you must know

These 19 topics are the whole theory the assignment needs. The last column says which build block uses each one, so you can read it just in time.

| Topic | What you must understand | Used in |
| --- | --- | --- |
| AWS basics | Region vs Availability Zone; account as the billing and permission boundary; ARN as a resource ID; shared responsibility; you pay for usage and for idle resources (ALB, interface endpoints, Fargate tasks). | 1.1 |
| IAM | Policy (JSON allow/deny, deny wins), role (assumed for temporary credentials), least privilege. ECS has two roles: the **task execution role** (pulls the image, writes logs, reads secrets for injection) and the **task role** (what your code calls). CDK `grant*` methods write least-privilege policies for you. | 1.1, 2.3 |
| CDK | App, stack, construct (L1/L2/L3), `bootstrap`, `synth`, `diff`, `deploy`, `destroy`, context (`-c local=true`), outputs. `RemovalPolicy.DESTROY`, `autoDeleteObjects` and `emptyOnDelete` so `cdk destroy` leaves nothing. `Tags.of(app).add(...)`. | 1.4, Day 2 |
| S3 | Bucket, key, prefix (`uploads/`, `outputs/`); Block Public Access; presigned PUT and GET (`@aws-sdk/s3-request-presigner`, 300 seconds); CORS for browser PUT; path-style vs virtual-hosted URLs; lifecycle expiry; EventBridge notifications on the bucket. | 1.4, 1.5 |
| EventBridge | Event, rule, event pattern, target. The S3 "Object Created" event shape (`detail.bucket.name`, `detail.object.key`) and filtering on bucket name plus a `prefix` match on the key. Why it beats direct S3-to-Lambda: more consumers later without touching the bucket. | 1.4, 1.6 |
| Lambda | Handler signature, event object, Node.js 22 runtime, `NodejsFunction` bundling with esbuild, timeout and memory, its log group, the `Errors` metric. EventBridge invokes it asynchronously, and Lambda retries a failed async call twice by default. | 1.6 |
| SQS | Standard queue, at-least-once delivery, long polling (`WaitTimeSeconds: 20`), visibility timeout (longer than processing time), `ApproximateReceiveCount`, redrive policy with `maxReceiveCount: 3`, DLQ, delete only after success. | 1.4, 1.7 |
| Idempotency | Processing the same message twice must give the same result: deterministic output keys, skip if already completed, conditional status updates. | 1.7 |
| DynamoDB | Partition key, sort key, item, Global Secondary Index, `Query` vs `Scan` (never scan), `ConditionExpression` for safe status changes, on-demand billing. | 1.4, 1.5, 1.7 |
| Docker for AWS | Multi-stage Dockerfile, `node:22-slim` (glibc, so `sharp` installs cleanly), building for `linux/amd64` (or ARM64 Fargate) when your laptop is Apple Silicon. | 1.3, 2.2 |
| ECR | One repository per service, `docker login` via `aws ecr get-login-password`, tag with Git commit SHA, scan on push, lifecycle rule for old images. | 2.2 |
| ECS on Fargate | Cluster, task definition (CPU/memory, container, port, env, secrets, logging), service (desired count, rolling deploy, circuit breaker), task, `awsvpc` networking. Smallest size: 256 CPU / 512 MB. | 2.3 |
| VPC | CIDR, public vs `PRIVATE_ISOLATED` subnets, route table, internet gateway, why no NAT Gateway, gateway endpoints (S3, DynamoDB: free) vs interface endpoints (ECR API, ECR Docker, Logs, SQS, Secrets Manager: per hour per AZ) with private DNS. | 2.1 |
| Security groups | Stateful firewall per resource; allow by source security group; AWS-managed prefix list for CloudFront origin-facing IPs. | 2.1 |
| ALB | Listener, target group with IP targets (required for Fargate), health check on `/health`, needs 2 AZs. | 2.3 |
| CloudFront | Distribution, origins, behaviours (default to S3, `/api/*` to ALB), Origin Access Control, caching disabled for the API, origin request policy, HTTPS for viewers, SPA error responses to `index.html`. Why it fixes mixed content and CORS: page and API share one origin. | 2.4 |
| Secrets Manager | A secret, injected into the container as an env var with `ecs.Secret.fromSecretsManager()`; the execution role reads it, your code never calls the API for it. | 1.4, 2.3 |
| CloudWatch | Log groups and retention, Logs Insights queries, metrics, alarms (threshold, period, evaluation periods, missing data), optional SNS action. | 1.3, 2.5, 2.7 |
| Local emulation | Docker Compose networking, Floci on port 4566, `AWS_ENDPOINT_URL` as the one switch, `cdklocal` and `awslocal`, path-style S3 when an endpoint is set. | 1.4 |

To study a topic fast: read the matching AWS developer guide page's "how it works" section, then build its block. Skip anything not in the middle column.

## Day 1 (Wed, Dec 16): working end to end on your laptop

By tonight, a PNG and a PDF uploaded from the React dashboard are processed and downloadable, and a broken PDF lands in the DLQ, all against Floci. It's about 10.5 hours.

### 1.1 Account and tools (1 h)

- Root user: turn on MFA, then stop using it.
- Create an AWS Budget (for example $10 a month, email at 50%, 80% and 100%) before anything else.
- Turn on S3 Block Public Access at the account level.
- Turn on IAM Identity Center, create your own user with an admin permission set for this sandbox, then `aws configure sso` and check with `aws sts get-caller-identity`.
- Install Node.js 22, Docker, AWS CLI v2, `npm i -g aws-cdk aws-cdk-local`, `pip install awscli-local`.
- Run `cdk bootstrap aws://<account-id>/ap-south-1` once.
- **Checkpoint:** `get-caller-identity` shows your account; the budget is listed.

### 1.2 Concepts sprint (45 min)

- Read the Part A rows for S3, EventBridge, Lambda, SQS, idempotency and DynamoDB.
- Redraw the target architecture from memory and say each arrow out loud: who calls whom, with which permission.
- **Checkpoint:** you can explain why the API never touches file bytes, and what happens on the third failed receive.

### 1.3 Repo scaffold (45 min)

```
apps/web            React + Vite + TS dashboard
apps/api            Express or Fastify, Dockerfile
apps/worker         SQS poller with sharp and pdf-lib, Dockerfile
functions/validate  Lambda handler
packages/shared     config from env, AWS client factory, pino logger, job types and status rules
infra/cdk           CDK app (one stack + an ECR stack)
infra/local         docker-compose.yml (Floci, api, worker, web)
docs/compatibility.md
```

- Use npm workspaces so all four parts share `packages/shared`.
- AWS client factory: read `AWS_ENDPOINT_URL` (SDK v3 also reads it automatically); create `S3Client` with `forcePathStyle: Boolean(process.env.AWS_ENDPOINT_URL)`.
- Logger: `pino()` at the top, `logger.child({ jobId })` everywhere a job is in hand.
- **Checkpoint:** `npm run build` passes in every workspace.

### 1.4 Emulator and infrastructure as code (1.25 h)

- Start Floci with the compose snippet from the assignment (image `floci/floci:2.7.0`, port 4566, Docker socket mounted).
- Write one CDK stack, `FileProcStack`, with a `local` context flag. Always created: uploads bucket (CORS, lifecycle, `eventBridgeEnabled: true`), outputs bucket, DynamoDB table + GSI, job queue + DLQ (`maxReceiveCount: 3`), EventBridge rule, validate Lambda, Secrets Manager secret. Created only when not local: VPC, endpoints, ECS, ALB, web bucket, CloudFront, alarms.
- Deploy locally: `cdklocal bootstrap` then `cdklocal deploy -c local=true`.
- **Checkpoint:** `awslocal s3 ls`, `awslocal sqs list-queues` and `awslocal dynamodb list-tables` show your resources.

### 1.5 API service (2 h)

- Build the endpoints listed in Design decisions, plus `GET /health`.
- Upload route: validate type and size from the request, create the job item (`pending`), return a presigned PUT URL (300 seconds) for `uploads/<jobId>/<filename>`, with the `ContentType` signed in.
- Download route: only for `completed` jobs; presigned GET on the output key.
- **Gotcha:** inside Compose the API reaches Floci at `http://aws:4566`, but the browser can't resolve `aws`. Presign with a second S3 client whose endpoint is `S3_PUBLIC_ENDPOINT=http://localhost:4566`. It's still only an env var, unset on AWS.
- **Checkpoint:** `curl` the upload route, `curl -X PUT` a file to the URL with the same `Content-Type`, and the object shows in `awslocal s3 ls`.

### 1.6 Validate Lambda (1 h)

- Read bucket and key from the EventBridge event; take `jobId` from the key.
- Cheap checks only: extension, size (`HeadObject`), magic bytes (`GetObject` with `Range: bytes=0-7`: `%PDF`, PNG signature, JPEG `FF D8 FF`).
- Valid: `SendMessage` `{ jobId, bucket, key, type }` to the job queue. Invalid: mark the job `failed` with a reason, don't enqueue.
- Log JSON with `jobId` on every line.
- **Checkpoint:** an upload produces one queue message (`awslocal sqs receive-message`) and Lambda logs carrying the `jobId`.

### 1.7 Worker service (2 h)

- Loop: `ReceiveMessage` (long polling, up to 10 messages), process, then `DeleteMessage` only on success.
- Conditional update `pending` → `processing`; if the job is already `completed`, delete the message and skip.
- Images: `sharp(buffer).resize(256).png()` to `outputs/<jobId>/thumbnail.png`. PDFs: `PDFDocument.load(bytes)`, then page count, title, author and dates to `outputs/<jobId>/metadata.json`.
- On error: log it, don't delete. If `ApproximateReceiveCount` is 3 or more, also set the job to `failed`, because SQS is about to move it to the DLQ.
- Handle `SIGTERM` so ECS can stop the task cleanly.
- **Checkpoint:** a PNG gets a thumbnail and the job reads `completed`.

### 1.8 React dashboard (1.5 h)

- File picker → `POST /api/uploads` → `fetch(url, { method: 'PUT', body: file, headers: { 'Content-Type': file.type } })`.
- Job table polling `GET /api/jobs` every 3 seconds: status badges, a Download button on `completed`, a Retry button on `failed`.
- Always call relative `/api/...`. Locally, Vite's `server.proxy` forwards `/api` to the API; on AWS, CloudFront does. The frontend code never changes.
- **Checkpoint:** the full flow works in the browser for a PNG, a JPG and a PDF.

### 1.9 Failure path and notes (30 min)

- Make `broken.pdf`: a `%PDF-1.7` header then random bytes. It passes the Lambda and fails `pdf-lib` three times.
- **Checkpoint:** the message reaches the DLQ (`awslocal sqs get-queue-attributes` on the DLQ, or MiniStack's `/_ministack/sqs/messages`), the job shows `failed`, and Retry runs it again.
- Start `docs/compatibility.md`: emulator name and version, and every difference you noticed.

## Day 2 (Thu, Dec 17): the same code on AWS

By tonight the platform runs behind one CloudFront HTTPS URL, a broken file fires the DLQ alarm, one job is traced by `jobId`, and `cdk destroy` has removed it all. It's about 10.5 hours. Deploy early and often: a first full deploy takes 15 to 25 minutes, mostly CloudFront.

### 2.1 Network (1.5 h)

- `new ec2.Vpc(this, 'Vpc', { maxAzs: 2, natGateways: 0, subnetConfiguration: [{ name: 'public', subnetType: SubnetType.PUBLIC }, { name: 'private', subnetType: SubnetType.PRIVATE_ISOLATED }] })`.
- Gateway endpoints: `vpc.addGatewayEndpoint()` for S3 and DynamoDB. The S3 one is also how tasks pull image layers from ECR.
- Interface endpoints: `vpc.addInterfaceEndpoint()` for `ECR`, `ECR_DOCKER`, `CLOUDWATCH_LOGS`, `SQS`, `SECRETS_MANAGER`, with private DNS on.
- Security groups: ALB inbound 80 from `ec2.PrefixList.fromLookup(this, 'Cf', { prefixListName: 'com.amazonaws.global.cloudfront.origin-facing' })`. API tasks inbound on the container port from the ALB group. Worker: no inbound. Endpoints: inbound 443 from the API and worker groups.
- **Checkpoint:** `cdk diff` shows no NAT Gateway and no public IPs on tasks.

### 2.2 ECR and images (1 h)

- A small `EcrStack` with `api` and `worker` repositories (`emptyOnDelete: true`, `removalPolicy: DESTROY`, scan on push, keep the last 10 images). Deploy it first so images exist before the services.
- Push script: `TAG=$(git rev-parse --short HEAD)`, `docker build --platform linux/amd64`, `docker tag`, `docker push` for each service.
- Pass the tag to the main stack: `cdk deploy -c imageTag=$TAG`, then `ecs.ContainerImage.fromEcrRepository(repo, tag)`.
- **Checkpoint:** both images are listed in ECR with the commit SHA tag.

### 2.3 ECS services (2 h)

- One cluster. Two Fargate task definitions at 256 CPU / 512 MB, each with its own log group (retention set, for example 1 week).
- Grants on each **task role** (nothing else, no wildcards): API gets `table.grantReadWriteData`, `uploads.grantPut`, `outputs.grantRead`, `queue.grantSendMessages` (for retry). Worker gets `queue.grantConsumeMessages`, `uploads.grantRead`, `outputs.grantPut`, `table.grantReadWriteData`. Lambda gets `uploads.grantRead`, `queue.grantSendMessages`, `table.grantWriteData`.
- Secrets: `secrets: { APP_CONFIG: ecs.Secret.fromSecretsManager(secret) }`. CDK grants the execution role read access.
- API service: ALB target group with IP targets, health check `/health`, listener on port 80. Worker service: no load balancer.
- Both: `vpcSubnets: { subnetType: SubnetType.PRIVATE_ISOLATED }`, `assignPublicIp: false`, `circuitBreaker: { rollback: true }`.
- **Checkpoint:** both services reach 1 running task and the target group shows healthy.

### 2.4 Web bucket and CloudFront (1.5 h)

- Private web bucket; `BucketDeployment` uploads `apps/web/dist`.
- Distribution: default behaviour `S3BucketOrigin.withOriginAccessControl(webBucket)`, `defaultRootObject: 'index.html'`, 403 and 404 mapped to `/index.html` for the SPA.
- Extra behaviour `/api/*`: `new LoadBalancerV2Origin(alb, { protocolPolicy: OriginProtocolPolicy.HTTP_ONLY })`, `CachePolicy.CACHING_DISABLED`, `OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER`, `AllowedMethods.ALLOW_ALL`.
- Your API routes must start with `/api`, because CloudFront passes the path through unchanged.
- Uploads bucket CORS: allow `PUT` from `https://<distribution domain>` on AWS and `http://localhost:5173` locally. Keeping everything in one stack avoids a cross-stack cycle here.
- **Checkpoint:** the CloudFront URL loads the dashboard and `/api/jobs` returns JSON.

### 2.5 Alarms, retention and tags (45 min)

- `dlq.metricApproximateNumberOfMessagesVisible()` alarm: threshold 0, `GREATER_THAN_THRESHOLD`, 1 evaluation period, missing data as not breaching.
- `validateFn.metricErrors()` alarm, threshold 0.
- Optional: an SNS topic with your email as the alarm action.
- Log retention on every log group, including the Lambda's. `Tags.of(app).add()` for `Project`, `Owner`, `Environment`.

### 2.6 Deploy and debug (1.5 h)

- Order: `cdk deploy EcrStack`, push images, `cdk diff`, `cdk deploy FileProcStack -c imageTag=$TAG`.
- Use the debugging cheat sheet below. Most first-deploy failures are a missing endpoint, a security group or a grant.

### 2.7 Prove it on AWS (1.5 h)

- Upload, process and download a PNG, a JPG and a PDF through the CloudFront URL.
- Upload `broken.pdf`: it fails 3 times, reaches the DLQ, the job shows `failed`, and the alarm enters `ALARM`. SQS metrics can take 5 to 10 minutes to show.
- In Logs Insights, select the API, Lambda and worker log groups and run `fields @timestamp, @log, msg | filter jobId = "<id>" | sort @timestamp asc`. Screenshot it.
- Optional, from the guide's checklist: prove one denial, for example calling `DeleteTable` with the worker's role fails.

### 2.8 Destroy and check (30 min)

- `cdk destroy --all`.
- Check that nothing is left: CloudFormation stacks, S3, ECR, log groups, VPC endpoints, load balancers, CloudFront.
- The `CDKToolkit` bootstrap stack stays on purpose. It costs close to nothing; delete it only when the course is over.

## Day 3 (Fri, Dec 18 morning): buffer and submission

Friday morning (3 to 4 hours) absorbs whatever slipped, then packages the proof.

1. Finish anything left from Day 1 or Day 2 first.
2. README: architecture, how to run locally (`docker compose up`, `cdklocal deploy -c local=true`), how to deploy (push script, `cdk deploy`), how to destroy, and a table of env vars for local vs AWS.
3. `docs/compatibility.md`: emulator and version, plus each difference from AWS (IAM not enforced, how DLQ moves showed, anything Floci did differently).
4. Evidence: screenshots of the dashboard, the alarm in `ALARM`, the DLQ message and the Logs Insights `jobId` trace.
5. If reviewers need it live, redeploy about an hour before the demo, then `cdk destroy` straight after.
6. Optional: run the flow once against the AWS Emulator as a second check (`127.0.0.1:9297`, `NODE_EXTRA_CA_CERTS` set).

## Design decisions to settle before coding

These five decisions shape all the code, so fix them once on Day 1 and reuse them in the API, Lambda, worker and UI.

### API contract

| Method and path | Does | Returns |
| --- | --- | --- |
| `GET /health` | ALB health check | `200 ok` |
| `POST /api/uploads` | Checks name, type, size; creates job as `pending` | `{ jobId, uploadUrl }` (presigned PUT, 300 s) |
| `GET /api/jobs` | Recent jobs from the GSI, newest first | List of jobs |
| `GET /api/jobs/:id` | One job | Job with status and result |
| `GET /api/jobs/:id/download` | Only when `completed` | `{ downloadUrl }` (presigned GET) |
| `POST /api/jobs/:id/retry` | Only when `failed`: resets to `pending`, sends a new queue message | Job |

### DynamoDB item

```json
{
  "pk": "FILE#<jobId>",
  "sk": "META",
  "gsi1pk": "JOBS",
  "gsi1sk": "<createdAt ISO>#<jobId>",
  "status": "pending",
  "fileName": "invoice.pdf",
  "contentType": "application/pdf",
  "inputKey": "uploads/<jobId>/invoice.pdf",
  "outputKey": "outputs/<jobId>/metadata.json",
  "attempts": 0,
  "error": null,
  "createdAt": "...",
  "updatedAt": "..."
}
```

Recent jobs: `Query` the GSI on `gsi1pk = "JOBS"`, `ScanIndexForward: false`, `Limit: 50`. One fixed GSI partition is fine at this scale.

### Status rules (conditional updates)

| Change | Who | Condition expression |
| --- | --- | --- |
| create → `pending` | API | `attribute_not_exists(pk)` |
| `pending` → `processing` | Worker | `#s = :pending` (also accept `processing` for a redelivered message) |
| `processing` → `completed` | Worker | `#s = :processing` |
| `pending` or `processing` → `failed` | Lambda (invalid file) or worker (3rd receive) | `#s IN (:pending, :processing)` |
| `failed` → `pending` | API retry | `#s = :failed` |

A `ConditionalCheckFailedException` means another copy already moved the job on: log it and move on, never overwrite. Retry is the only backward move, and only from `failed`.

### Idempotency

- Output keys depend only on `jobId`, so reprocessing overwrites the same object.
- The worker reads the job first and skips (and deletes the message) if it's already `completed`.
- Visibility timeout (for example 300 s) stays well above the slowest processing time.

### Env vars: the only thing that changes

| Variable | Local | AWS |
| --- | --- | --- |
| `AWS_ENDPOINT_URL` | `http://aws:4566` (in Compose) | not set |
| `S3_PUBLIC_ENDPOINT` | `http://localhost:4566` | not set |
| `AWS_REGION` | `ap-south-1` | set by ECS and Lambda |
| `AWS_ACCESS_KEY_ID` / `SECRET` | `test` / `test` | not set (role credentials) |
| `UPLOADS_BUCKET`, `OUTPUTS_BUCKET`, `TABLE_NAME`, `QUEUE_URL` | from `cdklocal` outputs | from CDK, set on the task or function |
| `APP_CONFIG` | from `.env` (gitignored) | injected from Secrets Manager |

## Debugging cheat sheet

Most first-time failures in this architecture are one of these twelve.

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Browser PUT fails with a CORS error | Bucket CORS missing your origin or `PUT` | Add the CloudFront domain and `localhost:5173`, methods `PUT`, headers `*` |
| PUT returns 403 `SignatureDoesNotMatch` | `Content-Type` sent differs from the signed one, or URL expired | Send exactly the type you signed; presign right before upload |
| Presigned URL points at `aws:4566` | Presigned with the in-Compose endpoint | Presign with the `S3_PUBLIC_ENDPOINT` client |
| Upload works, Lambda never runs | EventBridge not enabled on bucket, or pattern wrong | `eventBridgeEnabled: true`; pattern `source: aws.s3`, `detail-type: Object Created`, key `prefix: uploads/` |
| Lambda `AccessDenied` | Missing grant | Add the matching `grant*`; never `*` |
| Same job processed over and over | Visibility timeout shorter than processing, or message never deleted | Raise the timeout; delete after success |
| ECS task stops with `CannotPullContainerError` | No path to ECR from private subnets | ECR API + ECR Docker interface endpoints, S3 gateway endpoint, private DNS on, endpoint SG allows 443 |
| Task stops with `ResourceInitializationError` on secrets or logs | Missing Secrets Manager or Logs endpoint | Add the interface endpoint; check the execution role |
| Targets unhealthy, tasks keep restarting | Wrong port, no `/health`, or SG blocks ALB | Match container port and target group; ALB SG as source on the task SG |
| CloudFront returns 502 or 504 on `/api/*` | ALB SG doesn't allow the CloudFront prefix list, or origin set to HTTPS | Prefix list rule on port 80; `HTTP_ONLY` origin |
| `/api/*` returns the React app or 404 | API routes don't start with `/api` | Mount routes under `/api` |
| `cdk destroy` fails or leaves things | Non-empty bucket or repo, retained log groups | `autoDeleteObjects`, `emptyOnDelete`, `RemovalPolicy.DESTROY` everywhere |

The `sharp` module failing to load in the container means it was installed for another platform. Run `npm ci` inside the Docker build, on `node:22-slim`, for the same architecture Fargate runs.

## Requirement traceability checklist

Every requirement in the assignment maps to a block. Tick each one only when you have seen the proof.

**Functional**

- [ ] Upload PDF, PNG or JPG from the web dashboard (1.8, 2.7)
- [ ] Thumbnail for images; page count and metadata for PDFs (1.7)
- [ ] Statuses `pending`, `processing`, `completed`, `failed` shown on the dashboard (1.8)
- [ ] Download the output (1.5, 1.8)
- [ ] Retry a failed job (1.5, 1.9)

**Stated requirements**

- [ ] Browser uploads straight to S3 with a presigned URL; the API never handles file bytes (1.5)
- [ ] Processing is event-driven and asynchronous, with retries and a DLQ (1.4, 1.6, 1.7)
- [ ] Same code locally and on AWS, only env vars change (1.3, env var table)
- [ ] All AWS resources in CDK and removed with `cdk destroy` (1.4, Day 2, 2.8)

**Done when**

- [ ] Upload, processing and download work locally (1.9)
- [ ] Upload, processing and download work on AWS (2.7)
- [ ] A broken file ends up in the DLQ and triggers an alarm (1.9, 2.7)
- [ ] One job traced by `jobId` in CloudWatch (2.7)

**Tech stack**

- [ ] React + TypeScript + Vite frontend (1.8)
- [ ] Node.js LTS + TypeScript + Express or Fastify API (1.5)
- [ ] Worker in Node.js + TypeScript with `sharp` and `pdf-lib` (1.7)
- [ ] Lambda on Node.js 22, bundled with esbuild via `NodejsFunction` (1.6)
- [ ] AWS SDK for JavaScript v3 everywhere (1.3)
- [ ] CDK v2 in TypeScript (1.4)
- [ ] Docker and Docker Compose locally (1.4)
- [ ] JSON logs with `pino`, `jobId` on every line (1.3, 1.6, 1.7)

**Service hints**

- [ ] Presigned PUT valid 5 minutes; CORS on uploads bucket; Block Public Access; lifecycle rule to expire test files (1.4, 1.5)
- [ ] EventBridge notifications on the bucket; rule filters bucket name and `uploads/` prefix (1.4)
- [ ] Lambda validates and queues only; no heavy work (1.6)
- [ ] SQS at-least-once, idempotent worker, visibility timeout above processing time, DLQ after 3 receives (1.4, 1.7)
- [ ] Two ECS Fargate services; API behind ALB; worker has no inbound and polls SQS (2.3)
- [ ] One ECR repository per service, tagged with the Git commit SHA (2.2)
- [ ] ALB health check on `/health`, behind CloudFront `/api/*` (2.3, 2.4)
- [ ] DynamoDB key `FILE#<id>`, a GSI for recent jobs, conditional updates so status can't go backwards (1.4, Design decisions)
- [ ] CloudFront with OAC to a private bucket and an `/api/*` behaviour to the ALB (2.4)
- [ ] Secrets Manager injected with `ecs.Secret`; never in Git, images or logs (1.4, 2.3)
- [ ] Alarms on DLQ above 0 and on Lambda errors; log retention set (2.5)
- [ ] One task role per service via `grant*`; no wildcard actions or resources (2.3)
- [ ] Budget alert set first; no NAT Gateway; smallest Fargate size; `cdk destroy` after each session (1.1, 2.1, 2.3, 2.8)

**Network layout**

- [ ] ALB only in public subnets across 2 AZs (2.1, 2.3)
- [ ] ECS tasks in private isolated subnets, no public IPs (2.3)
- [ ] Lambda, S3, DynamoDB, SQS, EventBridge and CloudFront outside the VPC (2.1)
- [ ] Security groups: ALB from CloudFront prefix list; API from ALB only; worker none; endpoints 443 from API and worker (2.1)
- [ ] Gateway endpoints `s3`, `dynamodb`; interface endpoints `ecr.api`, `ecr.dkr`, `logs`, `sqs`, `secretsmanager` (2.1)

**Simulators**

- [ ] Floci as the default emulator, Docker socket mounted (1.4)
- [ ] `AWS_ENDPOINT_URL` is the single switch; path-style S3 only when it's set (1.3)
- [ ] IAM tested on the real sandbox account (2.7)
- [ ] `docs/compatibility.md` records emulator, version and differences (1.9, Day 3)
- [ ] Optional: MiniStack as an alternative; AWS Emulator as a second check (Day 3)

## Part B: exploratory topics (after you submit)

Everything below is in the learning guide but not needed for the assignment. Learn it in this order after Friday; each group builds on what the assignment already taught you.

| Order | Area | Topics from the guide | Guide checklist item it unlocks |
| --- | --- | --- | --- |
| 1 | Account basics | AWS Organizations and separate dev/staging/prod accounts; service quotas; CloudTrail; GuardDuty and Security Hub | Secure a sandbox account (finish the baseline) |
| 2 | Domains and TLS | Route 53 (alias records, health checks), ACM (CloudFront certificates must be in `us-east-1`), edge locations | Host a React build with a custom domain |
| 3 | Serverless API | API Gateway HTTP API (29-second timeout, cheaper than REST), REST API, Cognito user pools and JWT checks | API Gateway + Lambda + DynamoDB protected by Cognito |
| 4 | Relational data | RDS PostgreSQL (Multi-AZ, private subnets), RDS Proxy, Aurora and Aurora Serverless v2, Secrets Manager rotation | Add RDS PostgreSQL with credentials in Secrets Manager |
| 5 | CI/CD | GitHub Actions assuming an AWS role via OIDC; build once, deploy everywhere; pipeline with `cdk diff`, smoke test, approval; ECS circuit breaker, CodeDeploy blue/green, Lambda aliases; CodePipeline + CodeBuild | Deploy from CI with an OIDC role |
| 6 | Observability extras | CloudWatch dashboards, 5xx and latency alarms, SNS to Slack via Chatbot, X-Ray and OpenTelemetry (ADOT) tracing | One dashboard and a 5xx alarm |
| 7 | Security extras | IAM Identity Center deeper, KMS customer keys, WAF managed rules and rate limits, Shield Standard, SSM Parameter Store | Prove a least-privilege denial |
| 8 | Other storage | EBS, EFS, ElastiCache (Redis/Valkey), OpenSearch; DynamoDB beyond one table | None (reference) |
| 9 | Other messaging | SNS fan-out, EventBridge Scheduler, Step Functions, SES (sandbox, SPF/DKIM/DMARC), API Gateway WebSocket, AppSync GraphQL | None (reference) |
| 10 | Other compute | ECS on EC2, EC2 and Auto Scaling groups, EKS, Elastic Beanstalk, Amplify Hosting; Lambda cold starts and concurrency; ECS auto scaling on CPU or queue depth | None (reference) |
| 11 | Networking extras | NAT Gateway trade-offs, Network ACLs, NLB, the 3-tier VPC with a data subnet, bastion hosts | None (reference) |
| 12 | Cost habits | Cost Explorer by tag, data transfer charges (out to internet and between AZs), idle-cost items | Destroy everything and confirm an empty bill |

The assignment already covers five guide checklist items: the sandbox account (mostly), the S3 + CloudFront hosting (minus the custom domain), the container API on ECS behind an ALB in private subnets, async upload processing with a DLQ, and CDK for everything. The guide's three reference architectures are worth re-reading after the build: the third one is the shape you just built.

## Open questions to confirm

None of these block Day 1; ask your reviewer before Thursday afternoon.

- [ ] **Retry and "no backward status":** is `failed` → `pending` on retry acceptable? The plan allows only that one backward move.
- [ ] **What goes in Secrets Manager?** The assignment names no secret. The plan injects a placeholder `APP_CONFIG` JSON to show the pattern.
- [ ] **Submission format:** repo only, or a live demo on AWS? This decides whether to redeploy on Friday.
- [ ] **Sandbox account and Region:** is an account provided, and is `ap-south-1` right?
- [ ] **CI scope:** is the AWS Emulator "second check in CI" expected, or optional? The plan treats it as optional.
- [ ] **Floci details to check in its docs:** whether Lambdas it runs get the emulator endpoint automatically, and how it shows DLQ moves.
