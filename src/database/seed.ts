import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'crypto';
import { PrismaClient } from '@prisma/client';
import { z } from 'zod';

const prisma = new PrismaClient();
const config = z
  .object({
    SEED_ADMIN_EMAIL: z.string().email(),
    SEED_ADMIN_PASSWORD: z.string().min(12).max(72),
    SEED_OPERATOR_EMAIL: z.string().email(),
    SEED_OPERATOR_PASSWORD: z.string().min(12).max(72),
  })
  .parse(process.env);

async function main() {
  for (const user of [
    {
      name: 'Local Admin',
      email: config.SEED_ADMIN_EMAIL.toLowerCase(),
      password: config.SEED_ADMIN_PASSWORD,
      role: 'ADMIN' as const,
    },
    {
      name: 'Local Operator',
      email: config.SEED_OPERATOR_EMAIL.toLowerCase(),
      password: config.SEED_OPERATOR_PASSWORD,
      role: 'OPERATOR' as const,
    },
  ]) {
    const passwordHash = await bcrypt.hash(user.password, 12);
    await prisma.user.upsert({
      where: { email: user.email },
      update: { name: user.name, passwordHash, role: user.role, isActive: true },
      create: { name: user.name, email: user.email, passwordHash, role: user.role },
    });
  }
  const parameters = [
    { name: 'ph', canonicalUnit: 'pH', minimumValue: 0, maximumValue: 14 },
    { name: 'temperature', canonicalUnit: '°C', minimumValue: -50, maximumValue: 100 },
    { name: 'humidity', canonicalUnit: '%', minimumValue: 0, maximumValue: 100 },
    { name: 'dissolved_oxygen', canonicalUnit: 'mg/L', minimumValue: 0, maximumValue: 30 },
    { name: 'pressure', canonicalUnit: 'kPa', minimumValue: 0, maximumValue: 2000 },
  ];
  for (const parameter of parameters) {
    await prisma.parameter.upsert({
      where: { name: parameter.name },
      update: parameter,
      create: parameter,
    });
  }
  const ph = await prisma.parameter.findUniqueOrThrow({ where: { name: 'ph' } });
  const now = Date.now();
  for (const sample of [
    { key: 'SAMPLE-ONLINE', name: 'Sample online', minutes: 1 },
    { key: 'SAMPLE-STALE', name: 'Sample stale', minutes: 10 },
    { key: 'SAMPLE-OFFLINE', name: 'Sample offline', minutes: 30 },
  ]) {
    const secretHash = await bcrypt.hash(randomBytes(32).toString('base64url'), 12);
    const lastSeenAt = new Date(now - sample.minutes * 60_000);
    const device = await prisma.device.upsert({
      where: { deviceId: sample.key },
      update: { name: sample.name, lastSeenAt, isActive: true },
      create: {
        deviceId: sample.key,
        name: sample.name,
        site: 'Sample site',
        secretHash,
        lastSeenAt,
      },
    });
    if (sample.key === 'SAMPLE-ONLINE') {
      const rule = await prisma.alertRule.upsert({
        where: { id: 'sample-ph-rule' },
        update: { thresholdValue: 8, isActive: true },
        create: {
          id: 'sample-ph-rule',
          name: 'High pH',
          deviceId: device.id,
          parameterId: ph.id,
          operator: 'GT',
          thresholdValue: 8,
          severity: 'HIGH',
        },
      });
      await prisma.reading.upsert({
        where: { id: 'sample-ph-reading' },
        update: { value: 9, recordedAt: lastSeenAt, receivedAt: lastSeenAt },
        create: {
          id: 'sample-ph-reading',
          deviceId: device.id,
          parameterId: ph.id,
          value: 9,
          unit: 'pH',
          recordedAt: lastSeenAt,
          receivedAt: lastSeenAt,
        },
      });
      await prisma.alert.upsert({
        where: { id: 'sample-ph-alert' },
        update: {
          status: 'ACTIVE',
          triggeredAt: lastSeenAt,
          resolvedAt: null,
          acknowledgedAt: null,
        },
        create: {
          id: 'sample-ph-alert',
          deviceId: device.id,
          alertRuleId: rule.id,
          type: 'THRESHOLD_BREACH',
          severity: 'HIGH',
          message: 'Sample high pH',
          triggeredValue: 9,
          triggeredAt: lastSeenAt,
        },
      });
    }
  }
}

main()
  .catch(() => {
    console.error('Seed failed; check configuration and database connection');
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
