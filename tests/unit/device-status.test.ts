import { describe, expect, it, beforeAll } from 'vitest';

let deviceStatus: typeof import('../../src/modules/devices/device-status').deviceStatus;
beforeAll(async () => {
  process.env.DATABASE_URL ||= 'postgresql://unused:unused@localhost:5432/unit_test';
  process.env.JWT_SECRET ||= 'a'.repeat(32);
  process.env.CORS_ORIGIN ||= 'http://localhost:3000';
  ({ deviceStatus } = await import('../../src/modules/devices/device-status'));
});

describe('device status boundaries', () => {
  const now = new Date('2026-12-25T12:00:00Z');
  it('classifies never-seen devices offline', () =>
    expect(deviceStatus(null, now)).toBe('OFFLINE'));
  it('includes five minutes online', () =>
    expect(deviceStatus(new Date(now.getTime() - 5 * 60_000), now)).toBe('ONLINE'));
  it('includes fifteen minutes stale', () =>
    expect(deviceStatus(new Date(now.getTime() - 15 * 60_000), now)).toBe('STALE'));
  it('classifies a device offline after fifteen minutes', () =>
    expect(deviceStatus(new Date(now.getTime() - 15 * 60_000 - 1), now)).toBe('OFFLINE'));
});
