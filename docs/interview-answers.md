# Interview answers

## 1. Five retries after a timeout

The device sends the same idempotency key and ordered payload on each attempt. A unique `(deviceId, idempotencyKey)` constraint and transaction ensure one committed batch. The service normalizes timestamps and hashes the payload; an identical retry gets the original batch ID, count and receipt time, while a different payload gets 409. The device row lock serializes concurrent retries. Retain keys for at least the maximum retry horizon in production and monitor conflicts.

## 2. Future and late timestamps

An explicit offset is required and timestamps are stored as UTC instants. Small clock drift up to the configured tolerance is accepted unchanged; further future values are rejected. Readings within the configured age window are accepted and stored with both recorded and received times. Older ones are rejected. Late data older than a parameter's latest stored reading does not reverse current alert state. In production, monitor clock skew and consider quarantine and replay policies for devices with bad clocks.

## 3. Millions of readings per day

The current indexed PostgreSQL table handles basic queries but has no automated archival. At scale, partition by recorded time, choose a partition interval using actual workload and retention, and retain suitable device/time and parameter/time indexes on each partition. Archive expired partitions to object storage after verification, then detach or drop them according to policy. Plan for late data, partition pruning, backup, query plans and operational monitoring; test on representative volume before migrating.

## 4. Reliable offline alerts

The minute job finds candidates, locks each device and rechecks its latest state. A partial unique index allows only one unresolved offline alert per device. Successful telemetry resolves it in the same transaction that updates last seen. A process-local flag prevents overlapping runs, and database locks protect concurrent instances. Currently never-seen devices alert immediately and the job is not durable. Production should introduce a registration grace period, hysteresis where needed, monitored durable scheduling, retries and clock discipline, and regularly reconcile state after outages.

## 5. Commit succeeds but alert creation fails

In this implementation threshold alert creation is inside the telemetry transaction, so a failure rolls back the batch, readings and last-seen update too. The device retries the same idempotency key; a lost response after a successful commit returns the stored result. If work moves to background workers, the transaction should write a durable outbox event with the telemetry. An idempotent worker consumes it, retries failures and exposes stalled events for operational recovery. This application does not yet implement an outbox or workers.
