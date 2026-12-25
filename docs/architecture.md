# Architecture and walkthrough

Requests enter Express through Helmet, CORS and a size-limited JSON parser. Auth and telemetry have separate rate limits. User JWT middleware loads the current active user; device credentials are checked independently. Routes wire middleware and controllers. Controllers validate requests, call services and send responses; services apply business rules and Prisma accesses PostgreSQL. Errors go through one handler without leaking database details.

A device row lock serializes telemetry and the offline job for that device. Telemetry validation and all required writes happen within a transaction, and a composite unique key plus partial unique alert indexes protect database integrity. The stored hash is calculated from ordered normalized readings. The offline job rechecks the device after acquiring the lock to avoid creating an alert for a device that has reconnected.

The dashboard uses database counts and `COUNT(DISTINCT ...)` for alerting devices. Reading queries filter and paginate in PostgreSQL. There is no tenant model, distributed rate limit, secret rotation, durable scheduler, automatic retention cleanup or outbox. Before production, add these where appropriate along with TLS, operational monitoring, audit logging, backups, credential rotation, graceful shutdown and load testing.
