import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';

let app: typeof import('../../src/app').app;
let telemetrySchema: typeof import('../../src/modules/telemetry/telemetry.service').telemetrySchema;
let registerSchema: typeof import('../../src/modules/auth/auth.schema').registerSchema;

beforeAll(async () => {
  process.env.DATABASE_URL ||= 'postgresql://unused:unused@localhost:5432/unit_test';
  process.env.JWT_SECRET ||= 'a'.repeat(32);
  process.env.CORS_ORIGIN ||= 'http://localhost:3000';
  ({ app } = await import('../../src/app'));
  ({ telemetrySchema } = await import('../../src/modules/telemetry/telemetry.service'));
  ({ registerSchema } = await import('../../src/modules/auth/auth.schema'));
});

describe('request validation', () => {
  it('rejects an empty telemetry batch, invalid numbers and invalid timestamps', () => {
    expect(telemetrySchema.safeParse({ readings: [] }).success).toBe(false);
    const reading = {
      parameter: 'ph',
      value: Infinity,
      unit: 'pH',
      recordedAt: '2026-12-25T12:00:00Z',
    };
    expect(telemetrySchema.safeParse({ readings: [reading] }).success).toBe(false);
    expect(
      telemetrySchema.safeParse({ readings: [{ ...reading, value: 7, recordedAt: 'bad' }] })
        .success,
    ).toBe(false);
    expect(telemetrySchema.safeParse({ readings: [{ ...reading, value: 7 }] }).success).toBe(true);
  });
  it('normalizes email and rejects bcrypt passwords longer than 72 bytes', () => {
    const valid = registerSchema.parse({
      name: 'User',
      email: 'USER@example.test',
      password: 'secure-password',
    });
    expect(valid.email).toBe('user@example.test');
    expect(
      registerSchema.safeParse({
        name: 'User',
        email: 'user@example.test',
        password: '😀'.repeat(20),
      }).success,
    ).toBe(false);
  });
  it('rejects missing and invalid user credentials without reaching the database', async () => {
    expect((await request(app).get('/api/v1/devices')).status).toBe(401);
    expect(
      (await request(app).get('/api/v1/devices').set('Authorization', 'Bearer invalid')).status,
    ).toBe(401);
  });
  it('returns a consistent error for malformed JSON', async () => {
    const response = await request(app)
      .post('/api/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send('{bad');
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('INVALID_BODY');
  });
});
