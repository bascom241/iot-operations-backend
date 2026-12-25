import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';

let app: typeof import('../../src/app').app;
let db: typeof import('../../src/config/database').database;
let offline: typeof import('../../src/jobs/offline-device.job').checkOfflineDevices;
let adminToken: string;
let operatorToken: string;
let deviceSecret: string;
const deviceId = 'integration-device';

beforeAll(async () => {
  const url = new URL(process.env.DATABASE_URL || 'postgresql://localhost/invalid');
  if (
    process.env.ALLOW_TEST_DATABASE_RESET !== 'true' ||
    !url.pathname.slice(1).endsWith('_test')
  ) {
    throw new Error(
      'Integration tests require ALLOW_TEST_DATABASE_RESET=true and a database name ending in _test',
    );
  }
  process.env.JWT_SECRET ||= 'test-jwt-secret-with-at-least-32-characters';
  process.env.CORS_ORIGIN ||= 'http://localhost:3000';
  ({ app } = await import('../../src/app'));
  ({ database: db } = await import('../../src/config/database'));
  ({ checkOfflineDevices: offline } = await import('../../src/jobs/offline-device.job'));
  await db.alert.deleteMany();
  await db.alertRule.deleteMany();
  await db.reading.deleteMany();
  await db.telemetryBatch.deleteMany();
  await db.device.deleteMany();
  await db.parameter.deleteMany();
  await db.user.deleteMany();
  await db.parameter.createMany({
    data: [
      { name: 'ph', canonicalUnit: 'pH', minimumValue: 0, maximumValue: 14 },
      { name: 'temperature', canonicalUnit: '°C', minimumValue: -50, maximumValue: 100 },
    ],
  });
  await db.user.create({
    data: {
      name: 'Admin',
      email: 'admin@example.test',
      passwordHash: await bcrypt.hash('admin-password-123', 10),
      role: 'ADMIN',
    },
  });
  const login = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'admin@example.test', password: 'admin-password-123' });
  adminToken = login.body.data.token;
});

afterAll(async () => {
  if (db) await db.$disconnect();
});

const reading = (value = 7) => ({
  parameter: 'ph',
  value,
  unit: 'pH',
  recordedAt: new Date().toISOString(),
});
const telemetry = (key: string, body: unknown, secret = deviceSecret) =>
  request(app)
    .post(`/api/v1/devices/${deviceId}/telemetry`)
    .set('Authorization', `Bearer ${secret}`)
    .set('Idempotency-Key', key)
    .send(body);

describe('authentication and devices', () => {
  it('reports a healthy database', async () => {
    const response = await request(app).get('/health');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ success: true, database: 'available' });
  });
  it('registers an operator and rejects duplicate email', async () => {
    const payload = {
      name: 'Operator',
      email: 'operator@example.test',
      password: 'operator-password-123',
    };
    expect((await request(app).post('/api/v1/auth/register').send(payload)).status).toBe(201);
    expect((await request(app).post('/api/v1/auth/register').send(payload)).status).toBe(409);
    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: payload.email, password: payload.password });
    expect(login.status).toBe(200);
    operatorToken = login.body.data.token;
    expect(
      (
        await request(app)
          .post('/api/v1/auth/login')
          .send({ email: payload.email, password: 'wrong' })
      ).status,
    ).toBe(401);
  });
  it('rejects missing and invalid tokens and operator registration of devices', async () => {
    expect((await request(app).get('/api/v1/devices')).status).toBe(401);
    expect(
      (await request(app).get('/api/v1/devices').set('Authorization', 'Bearer invalid')).status,
    ).toBe(401);
    expect(
      (
        await request(app)
          .post('/api/v1/devices')
          .set('Authorization', `Bearer ${operatorToken}`)
          .send({})
      ).status,
    ).toBe(403);
  });
  it('registers a device once without exposing its hash', async () => {
    const payload = { deviceId, name: 'Test device', site: 'Test site' };
    const result = await request(app)
      .post('/api/v1/devices')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(payload);
    expect(result.status).toBe(201);
    expect(result.body.data.device.secretHash).toBeUndefined();
    deviceSecret = result.body.data.secret;
    expect(
      (
        await request(app)
          .post('/api/v1/devices')
          .set('Authorization', `Bearer ${adminToken}`)
          .send(payload)
      ).status,
    ).toBe(409);
    expect((await telemetry('invalid-secret', { readings: [reading()] }, 'bad')).status).toBe(401);
    expect(
      (
        await request(app)
          .post('/api/v1/devices/other/telemetry')
          .set('Authorization', `Bearer ${deviceSecret}`)
          .set('Idempotency-Key', 'bad')
          .send({ readings: [reading()] })
      ).status,
    ).toBe(401);
  });
});

describe('telemetry and alerts', () => {
  it('validates complete batches and does not persist invalid data', async () => {
    const invalids = [
      { readings: [] },
      { readings: [{ ...reading(), parameter: 'unknown' }] },
      { readings: [{ ...reading(), unit: 'wrong' }] },
      { readings: [{ ...reading(), recordedAt: 'invalid' }] },
      { readings: [{ ...reading(), recordedAt: new Date(Date.now() + 3600_000).toISOString() }] },
      { readings: [{ ...reading(), value: 15 }] },
      { readings: [reading(), { ...reading(), unit: 'wrong' }] },
    ];
    for (const [index, payload] of invalids.entries()) {
      expect([400, 422]).toContain((await telemetry(`invalid-${index}`, payload)).status);
    }
    expect(await db.reading.count()).toBe(0);
  });
  it('accepts a batch, records last seen, and handles retries and conflicts', async () => {
    const payload = {
      readings: [
        reading(),
        { parameter: 'temperature', value: 28, unit: '°C', recordedAt: new Date().toISOString() },
      ],
    };
    const first = await telemetry('batch', payload);
    expect(first.status).toBe(201);
    expect(first.body.data.acceptedCount).toBe(2);
    expect((await telemetry('batch', payload)).body.data.duplicate).toBe(true);
    expect((await telemetry('batch', { readings: [reading(8)] })).status).toBe(409);
    expect(await db.reading.count()).toBe(2);
    expect((await db.device.findUniqueOrThrow({ where: { deviceId } })).lastSeenAt).not.toBeNull();
    const results = await Promise.all(
      Array.from({ length: 5 }, () => telemetry('concurrent', payload)),
    );
    expect(results.map((r) => r.status).sort()).toEqual([200, 200, 200, 200, 201]);
    expect(await db.reading.count()).toBe(4);
  });
  it('creates, acknowledges, resolves and deduplicates threshold alerts', async () => {
    const rule = await request(app)
      .post('/api/v1/alert-rules')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'High pH',
        deviceId,
        parameter: 'ph',
        operator: 'GT',
        thresholdValue: 8,
        severity: 'HIGH',
      });
    expect(rule.status).toBe(201);
    expect((await telemetry('breach-1', { readings: [reading(9)] })).status).toBe(201);
    expect((await telemetry('breach-2', { readings: [reading(10)] })).status).toBe(201);
    const active = await db.alert.findMany({
      where: { type: 'THRESHOLD_BREACH', status: 'ACTIVE' },
    });
    expect(active).toHaveLength(1);
    expect(
      (
        await request(app)
          .patch(`/api/v1/alerts/${active[0].id}/acknowledge`)
          .set('Authorization', `Bearer ${operatorToken}`)
      ).status,
    ).toBe(200);
    expect(
      (
        await request(app)
          .patch(`/api/v1/alerts/${active[0].id}/resolve`)
          .set('Authorization', `Bearer ${operatorToken}`)
      ).status,
    ).toBe(200);
    expect((await telemetry('normal', { readings: [reading(7)] })).status).toBe(201);
    expect(await db.alert.count({ where: { type: 'THRESHOLD_BREACH', status: 'ACTIVE' } })).toBe(0);
  });
  it('rolls back telemetry and last seen if alert creation fails', async () => {
    const device = await db.device.findUniqueOrThrow({ where: { deviceId } });
    const before = await db.reading.count();
    await db.$executeRawUnsafe(
      'ALTER TABLE "Alert" ADD CONSTRAINT "test_reject_value" CHECK ("triggeredValue" IS NULL OR "triggeredValue" <> 13)',
    );
    try {
      const result = await telemetry('rollback', { readings: [reading(13)] });
      expect(result.status).toBe(500);
      expect(await db.reading.count()).toBe(before);
      expect(
        await db.telemetryBatch.findUnique({
          where: { deviceId_idempotencyKey: { deviceId: device.id, idempotencyKey: 'rollback' } },
        }),
      ).toBeNull();
      expect((await db.device.findUniqueOrThrow({ where: { id: device.id } })).lastSeenAt).toEqual(
        device.lastSeenAt,
      );
    } finally {
      await db.$executeRawUnsafe('ALTER TABLE "Alert" DROP CONSTRAINT "test_reject_value"');
    }
  });
  it('resolves an unresolved threshold alert on a normal reading', async () => {
    expect((await telemetry('breach-again', { readings: [reading(9)] })).status).toBe(201);
    expect(await db.alert.count({ where: { type: 'THRESHOLD_BREACH', status: 'ACTIVE' } })).toBe(1);
    expect((await telemetry('normal-again', { readings: [reading(7)] })).status).toBe(201);
    expect(await db.alert.count({ where: { type: 'THRESHOLD_BREACH', status: 'ACTIVE' } })).toBe(0);
  });
  it('creates one offline alert and resolves it on reconnection', async () => {
    await db.device.update({
      where: { deviceId },
      data: { lastSeenAt: new Date(Date.now() - 3600_000) },
    });
    await offline();
    await offline();
    expect(await db.alert.count({ where: { type: 'DEVICE_OFFLINE', status: 'ACTIVE' } })).toBe(1);
    expect((await telemetry('reconnect', { readings: [reading()] })).status).toBe(201);
    expect(await db.alert.count({ where: { type: 'DEVICE_OFFLINE', status: 'ACTIVE' } })).toBe(0);
  });
  it('treats a successful idempotent retry as a reconnection', async () => {
    const payload = { readings: [reading()] };
    expect((await telemetry('retry-reconnect', payload)).status).toBe(201);
    await db.device.update({
      where: { deviceId },
      data: { lastSeenAt: new Date(Date.now() - 3600_000) },
    });
    await offline();
    expect(await db.alert.count({ where: { type: 'DEVICE_OFFLINE', status: 'ACTIVE' } })).toBe(1);
    const response = await telemetry('retry-reconnect', payload);
    expect(response.status).toBe(200);
    expect(response.body.data.duplicate).toBe(true);
    expect(await db.alert.count({ where: { type: 'DEVICE_OFFLINE', status: 'ACTIVE' } })).toBe(0);
  });
  it('counts online, stale, offline, and alerting devices in the dashboard', async () => {
    const existing = await db.device.findUniqueOrThrow({ where: { deviceId } });
    const stale = await db.device.create({
      data: {
        deviceId: 'dashboard-stale',
        name: 'Stale',
        site: 'Test',
        secretHash: existing.secretHash,
        lastSeenAt: new Date(Date.now() - 10 * 60_000),
      },
    });
    const offlineDevice = await db.device.create({
      data: {
        deviceId: 'dashboard-offline',
        name: 'Offline',
        site: 'Test',
        secretHash: existing.secretHash,
        lastSeenAt: new Date(Date.now() - 30 * 60_000),
      },
    });
    await db.alert.create({
      data: {
        deviceId: stale.id,
        type: 'DEVICE_OFFLINE',
        severity: 'HIGH',
        message: 'Test dashboard alert',
      },
    });
    try {
      const response = await request(app)
        .get('/api/v1/dashboard/summary')
        .set('Authorization', `Bearer ${operatorToken}`);
      expect(response.status).toBe(200);
      expect(response.body.data).toMatchObject({
        totalActiveDevices: 3,
        onlineDevices: 1,
        staleDevices: 1,
        offlineDevices: 1,
        devicesWithActiveAlerts: 1,
        totalActiveAlerts: 1,
        totalAcknowledgedAlerts: 0,
      });
    } finally {
      await db.alert.deleteMany({ where: { deviceId: stale.id } });
      await db.device.deleteMany({ where: { id: { in: [stale.id, offlineDevice.id] } } });
    }
  });
  it('rejects inactive devices and provides dashboard and readings', async () => {
    const summary = await request(app)
      .get('/api/v1/dashboard/summary')
      .set('Authorization', `Bearer ${operatorToken}`);
    expect(summary.status).toBe(200);
    expect(summary.body.data.totalActiveDevices).toBe(1);
    expect(summary.body.data.onlineDevices).toBe(1);
    expect(summary.body.data.staleDevices).toBe(0);
    expect(summary.body.data.offlineDevices).toBe(0);
    expect(summary.body.data.devicesWithActiveAlerts).toBe(0);
    expect(
      (
        await request(app)
          .get(`/api/v1/devices/${deviceId}/readings?parameter=ph`)
          .set('Authorization', `Bearer ${operatorToken}`)
      ).status,
    ).toBe(200);
    await db.device.update({ where: { deviceId }, data: { isActive: false } });
    expect((await telemetry('inactive', { readings: [reading()] })).status).toBe(401);
  });
});
