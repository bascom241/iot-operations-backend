# POD IoT operations backend

A modular Express API for registering devices, authenticating users and devices, receiving telemetry, querying readings, and tracking threshold and offline alerts. PostgreSQL is the source of truth. All telemetry writes and alert changes are synchronous.

## Stack and layout

Node.js, TypeScript, Express, PostgreSQL, Prisma, Zod, bcryptjs, JWT, Pino, node-cron, Vitest and Supertest. `src/app.ts` composes routes; `src/server.ts` connects and starts the scheduler. `src/modules` contains feature routes, controllers and services, `src/common` contains shared middleware, `src/jobs` contains the monitor, `prisma` holds the schema and migrations, and `tests` contains unit and integration tests.

## Data model

Users have ADMIN or OPERATOR roles. Devices have a unique external identifier and hashed secret. Parameters define supported units and ranges. Readings refer to a device and parameter and retain both measurement and receipt times. Telemetry batches hold the retry key and normalized payload hash. Alert rules belong to a device and parameter; alerts refer to a device and optionally a rule. Foreign keys, query indexes, batch uniqueness and partial unique indexes for unresolved alerts are in the migration.

## Local setup without Docker

Install Node.js 22 LTS and PostgreSQL, and create separate development and test databases. Copy `.env.example` to `.env`, replace every placeholder with local credentials, set `DATABASE_URL` to your development database, and choose a random JWT secret of at least 32 characters. Set distinct seed emails and passwords. Never use these local credentials in production.

```powershell
npm.cmd install
npm.cmd run db:generate
npm.cmd run db:deploy
npm.cmd run db:seed
npm.cmd run build
npm.cmd run dev
```

Use `npm.cmd` in PowerShell if script execution policy prevents `npm.ps1`. `GET http://localhost:3000/health` checks database availability. Seeded sample devices demonstrate statuses at seed time; their randomly generated credentials are discarded, so register a new device to send telemetry. The sample timestamps age normally. Re-running the seed resets the example users' passwords and example device timestamps; use only in a development database. Reset the development database with `npx.cmd prisma migrate reset` only when its data may be discarded.

## Interactive API reference

Start the API and open `http://localhost:3000/docs` (use your configured `PORT` if different). The downloadable OpenAPI document is available at `/openapi.json`. Scalar loads its pinned browser bundle from jsDelivr, so the documentation UI needs internet access; the OpenAPI document is served locally. API requests in the UI use the same server as the documentation page.

In Scalar, log in and use the returned JWT for endpoints marked **UserBearer**. To submit telemetry, register a device as an administrator, copy the one-time device secret, and use it for **DeviceBearer** instead. Include an `Idempotency-Key` and replace example timestamps with current timestamps. Authentication is not configured to persist across page reloads. The documentation routes are public; restrict access at the deployment boundary if the API description is not intended to be public.

## Tests

Create a **separate** database whose name ends in `_test`. Copy `.env.test.example` to `.env.test`, configure that database and set `ALLOW_TEST_DATABASE_RESET=true`. The integration suite deletes data from all application tables in this database. Never point it at shared or production data. Apply migrations using its URL before testing:

```powershell
$env:DATABASE_URL = 'postgresql://USER:PASSWORD@localhost:5432/pod_iot_test?schema=public'
npx.cmd prisma migrate deploy
Remove-Item Env:DATABASE_URL
npm.cmd test
npm.cmd run format:check
```

The test guard requires both the explicit reset flag and a database name ending in `_test`; it is not a substitute for checking the connection string. Run unit tests alone with `npx.cmd vitest run tests/unit`.

## Authentication and authorization

Public registration always creates an OPERATOR; initial administrators are provisioned by the seed script. Passwords are hashed with bcrypt. Login returns a one-hour JWT; each authenticated request checks that the user remains active and reads the current role from the database. ADMIN registers and updates devices and creates rules. ADMIN and OPERATOR can inspect data and manage alert lifecycle. There is no organization tenancy in this assessment.

Device authentication is independent: registration produces 32 random bytes encoded as a bearer secret, stores only a bcrypt hash, and returns the raw value once. Send it only over TLS and store it securely on the device. The route identity selects the hash to verify, and inactive devices are rejected. Deactivation revokes access; reactivation restores the same secret. There is no rotation endpoint: for a compromised secret deactivate the device and replace it through an administrative database procedure until rotation is implemented.

## Ingestion and retries

Submit `{ "readings": [...] }` with a device bearer secret and `Idempotency-Key`. One reading is a one-element array. The request is validated all-or-nothing, with exact case-sensitive names and canonical units. Example range assumptions are pH 0–14, temperature -50–100 °C, humidity 0–100%, dissolved oxygen 0–30 mg/L and pressure 0–2000 kPa; these are application assumptions, not universal physical limits. Adjust parameter rows for the deployment.

The payload hash covers the ordered array after timestamp normalization to UTC, so equivalent timezone offsets hash the same. The same device and key with the same payload returns the original batch identifier, count and receipt time with `duplicate: true`; a different payload yields 409. Array order matters. The database unique constraint protects the retry key. A per-device row lock serializes ingestion and offline checks; the batch, readings, last-seen update, threshold alerts and reconnect resolution commit together. A retry after an uncertain response must use the same key and payload.

Timestamps require an explicit UTC offset. Values up to `FUTURE_TOLERANCE_SECONDS` ahead are accepted and preserved; later values are rejected. Values older than `RETENTION_DAYS` are rejected, while late readings inside that window are stored. Late readings older than the latest reading for that parameter do not change the current threshold-alert state. A reading at the latest timestamp is processed in arrival order. There is no automated deletion job: the retention window is an ingestion acceptance policy, not data archival.

## Status and alerts

For active device dashboard counts, ONLINE means last seen at most `ONLINE_MINUTES` ago, STALE means older than that but at most `OFFLINE_MINUTES`, and OFFLINE means older or never seen. Device detail also shows the derived status for inactive devices; `isActive` separately controls authorization. A minute cron job detects offline active devices, including never-seen devices, and skips overlapping runs within a process. Ingestion resolves unresolved offline alerts on reconnect. Partial unique indexes prevent duplicate unresolved offline alerts and threshold alerts even across processes.

A breach creates one unresolved alert per device/rule. ACKNOWLEDGED is still unresolved. The next non-breaching current reading resolves it; users can also acknowledge or resolve manually. Manual resolution does not disable the rule: a later breach creates another alert. If no readings arrive, a threshold alert remains unresolved. The scheduler needs a dedicated singleton or managed scheduler with durable retries and monitoring in a multi-instance deployment; row locks and indexes protect duplicate creation but do not provide durable scheduling or a grace period for new devices.

## Configuration and security

`.env.example` lists the port, database URL, JWT secret, CORS origin, maximum batch size, future tolerance, ingestion age window, device status cutoffs and seed credentials. Helmet, an explicit CORS origin, body limits, schema validation, separate auth and telemetry rate limits, credential hashing, role checks and centralized sanitized errors provide baseline protection. Pino logs operational events without request bodies or credentials. Rate limits are in memory and per process; production needs shared enforcement at a trusted gateway. Configure TLS, PostgreSQL backups, secret management, observability, startup/readiness probes and carefully scoped database permissions before deployment.

The device lock gives correctness at this scale but limits concurrent processing per device. A production evolution could write telemetry and an outbox event in one database transaction; durable workers would process events idempotently and retry with monitoring and dead-letter handling. See [architecture](docs/architecture.md), [API examples](docs/api-examples.md), and [interview answers](docs/interview-answers.md).
