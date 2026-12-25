# API contract and examples

Base URL: `http://localhost:3000`. All API responses use `success`. Lists include `pagination` with `page`, `pageSize`, `total` and `totalPages`. Errors use `{ "success": false, "error": { "code": "...", "message": "..." } }`; validation errors can include `details`. Request-body validation errors are 400, credential failures 401, role failures 403, missing resources 404, conflicts 409, invalid measurement semantics 422, rate limiting 429 and unexpected failures 500. Oversized requests return 413. Health returns 503 if the database is unavailable. Malformed JSON is 400. HTTP examples below omit the host and JSON content-type header for brevity.

Use the administrator created by the seed script; public registration creates only OPERATOR accounts. Replace all placeholder values before sending requests.

## Health

`GET /health` — public; no body or query. Returns 200 `{ "success": true, "database": "available" }` or 503.

## Users

`POST /api/v1/auth/register` — public; no query. Body `{ "name": "Ada", "email": "ada@example.test", "password": "a-long-local-password" }`. Returns 201 `{ "success": true, "data": { "id": "...", "name": "Ada", "email": "ada@example.test", "role": "OPERATOR", "createdAt": "..." } }`. Duplicate email: 409; invalid input: 400; rate limit: 429.

`POST /api/v1/auth/login` — public; no query. Body `{ "email": "ada@example.test", "password": "a-long-local-password" }`. Returns 200 `{ "success": true, "data": { "token": "JWT", "user": { "id": "...", "name": "Ada", "email": "ada@example.test", "role": "OPERATOR" } } }`. Wrong credentials: 401. User-protected endpoints require `Authorization: Bearer JWT`.

## Devices

`POST /api/v1/devices` — ADMIN. Body `{ "deviceId": "POD-001", "name": "Pond sensor", "site": "North pond", "location": "Pier 1", "metadata": { "model": "A1" } }`; at least one of site and location is required. Returns 201 `{ "success": true, "data": { "device": { "deviceId": "POD-001", "name": "Pond sensor", "isActive": true, "status": "OFFLINE", "lastSeenAt": null }, "secret": "DEVICE_SECRET" } }`. Copy and securely store the secret immediately. Duplicate deviceId: 409.

`GET /api/v1/devices?page=1&pageSize=20&isActive=true` — ADMIN or OPERATOR. No body. `isActive` is optional and is `true` or `false`; pagination defaults to 1 and 20, maximum page size 100. Returns 200 `{ "success": true, "data": [{ "deviceId": "POD-001", "status": "ONLINE", "isActive": true }], "pagination": { "page": 1, "pageSize": 20, "total": 1, "totalPages": 1 } }`. No hashes are returned.

`GET /api/v1/devices/POD-001` — ADMIN or OPERATOR; no body or query. Returns 200 `{ "success": true, "data": { "deviceId": "POD-001", "name": "Pond sensor", "status": "ONLINE", "isActive": true } }`; unknown device: 404.

`PATCH /api/v1/devices/POD-001` — ADMIN. Body may include `name`, `site`, `location`, `metadata`, or `isActive`, for example `{ "isActive": false }`. Returns 200 with updated device data; unknown device: 404. Deactivated devices cannot submit telemetry.

## Telemetry

`POST /api/v1/devices/POD-001/telemetry` — device bearer secret, not a user token. Add `Idempotency-Key: batch-001`. No query. Use current timestamps in the configured acceptance window:

```json
{
  "readings": [
    { "parameter": "ph", "value": 7.2, "unit": "pH", "recordedAt": "2026-12-23T06:30:00Z" },
    {
      "parameter": "temperature",
      "value": 28.4,
      "unit": "°C",
      "recordedAt": "2026-12-23T06:30:00Z"
    }
  ]
}
```

A one-element array is a single reading. A new batch returns 201 `{ "success": true, "data": { "batchId": "...", "acceptedCount": 2, "receivedAt": "...", "duplicate": false } }`. Repeat the exact payload and key to get 200 with the same ID, count, receipt time and `duplicate: true`. A reused key with a different normalized payload returns 409. Invalid structure returns 400; unsupported parameter, unit, range or timestamp window returns 422; invalid, mismatched or inactive device credentials return 401. The full batch is rejected if any reading is invalid.

## Readings

`GET /api/v1/devices/POD-001/readings?parameter=ph&start=2026-12-01T00%3A00%3A00Z&end=2026-12-31T23%3A59%3A59Z&order=desc&page=1&pageSize=20` — ADMIN or OPERATOR. All filters are optional; `order` is `asc` or `desc`, default `desc`. Returns 200 `{ "success": true, "data": [{ "id": "...", "value": 7.2, "unit": "pH", "recordedAt": "...", "receivedAt": "...", "parameter": { "name": "ph" } }], "pagination": { "page": 1, "pageSize": 20, "total": 1, "totalPages": 1 } }`. Unknown device: 404; invalid query: 400.

## Rules and alerts

`POST /api/v1/alert-rules` — ADMIN. Body `{ "name": "High pH", "deviceId": "POD-001", "parameter": "ph", "operator": "GT", "thresholdValue": 8, "severity": "HIGH", "isActive": true }`. Operators: `GT`, `GTE`, `LT`, `LTE`; severity: `LOW`, `MEDIUM`, `HIGH`, `CRITICAL`. Returns 201 with the created rule under `data`. Unknown device: 404; unsupported parameter: 422.

`GET /api/v1/alert-rules?page=1&pageSize=20` — ADMIN or OPERATOR; no body. Returns 200 with an array of rules under `data` and pagination metadata.

To trigger the example rule, submit a fresh telemetry batch containing pH 9 and a new idempotency key.

`GET /api/v1/alerts?status=ACTIVE&severity=HIGH&page=1&pageSize=20` — ADMIN or OPERATOR; no body. Filters are optional; status is `ACTIVE`, `ACKNOWLEDGED`, or `RESOLVED`. Returns 200 `{ "success": true, "data": [{ "id": "ALERT_ID", "type": "THRESHOLD_BREACH", "severity": "HIGH", "status": "ACTIVE", "triggeredValue": 9 }], "pagination": { "page": 1, "pageSize": 20, "total": 1, "totalPages": 1 } }`.

`PATCH /api/v1/alerts/ALERT_ID/acknowledge` — ADMIN or OPERATOR; no body or query. Returns 200 with the updated alert under `data`; missing alert: 404; invalid state: 409.

`PATCH /api/v1/alerts/ALERT_ID/resolve` — ADMIN or OPERATOR; no body or query. Returns 200 with the updated alert under `data`; missing alert: 404; invalid state: 409.

## Dashboard

`GET /api/v1/dashboard/summary` — ADMIN or OPERATOR; no body or query. Returns 200 `{ "success": true, "data": { "totalActiveDevices": 3, "onlineDevices": 1, "staleDevices": 1, "offlineDevices": 1, "devicesWithActiveAlerts": 1, "totalActiveAlerts": 1, "totalAcknowledgedAlerts": 0 } }`. Alerting-device count includes unresolved ACTIVE and ACKNOWLEDGED alerts on active devices.
