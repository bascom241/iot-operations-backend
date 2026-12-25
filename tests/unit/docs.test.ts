import { createHash } from 'crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';

let app: typeof import('../../src/app').app;

beforeAll(async () => {
  process.env.DATABASE_URL ||= 'postgresql://unused:unused@localhost:5432/unit_test';
  process.env.JWT_SECRET ||= 'a'.repeat(32);
  process.env.CORS_ORIGIN ||= 'http://localhost:3000';
  ({ app } = await import('../../src/app'));
});

describe('Scalar API documentation', () => {
  it('serves the API reference with a matching inline-script CSP hash', async () => {
    const response = await request(app).get('/docs');
    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toContain('text/html');
    expect(response.text).toContain('@scalar/api-reference@1.89.0');
    expect(response.text).toContain("url: '/openapi.json'");
    const inlineScript = response.text.match(/<script>([\s\S]*?)<\/script>/)?.[1];
    expect(inlineScript).toBeDefined();
    const hash = createHash('sha256').update(inlineScript!).digest('base64');
    expect(response.headers['content-security-policy']).toContain(`'sha256-${hash}'`);
    expect(response.headers['content-security-policy']).toContain("connect-src 'self'");
  });

  it('serves an OpenAPI document covering every route and both credential types', async () => {
    const response = await request(app).get('/openapi.json');
    expect(response.status).toBe(200);
    expect(response.body.openapi).toBe('3.0.3');
    expect(response.body.servers[0].url).toBe('/');
    const paths = response.body.paths;
    expect(paths['/health'].get.security).toEqual([]);
    expect(paths['/api/v1/auth/register'].post.security).toEqual([]);
    expect(paths['/api/v1/auth/login'].post.security).toEqual([]);
    expect(paths['/api/v1/devices'].post.security).toEqual([{ UserBearer: [] }]);
    expect(paths['/api/v1/devices/{deviceId}/telemetry'].post.security).toEqual([
      { DeviceBearer: [] },
    ]);
    expect(paths['/api/v1/devices/{deviceId}/telemetry'].post.parameters).toContainEqual(
      expect.objectContaining({ name: 'Idempotency-Key', in: 'header', required: true }),
    );
    expect(Object.keys(paths).sort()).toEqual(
      [
        '/api/v1/alert-rules',
        '/api/v1/alerts',
        '/api/v1/alerts/{alertId}/acknowledge',
        '/api/v1/alerts/{alertId}/resolve',
        '/api/v1/auth/login',
        '/api/v1/auth/register',
        '/api/v1/dashboard/summary',
        '/api/v1/devices',
        '/api/v1/devices/{deviceId}',
        '/api/v1/devices/{deviceId}/readings',
        '/api/v1/devices/{deviceId}/telemetry',
        '/health',
      ].sort(),
    );
  });
});
