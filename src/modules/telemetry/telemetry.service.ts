import { createHash } from 'crypto';
import bcrypt from 'bcryptjs';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { database } from '../../config/database';
import { env } from '../../config/env';
import { logger } from '../../config/logger';
import { AppError } from '../../common/app-error';

const readingSchema = z
  .object({
    parameter: z.string().trim().min(1),
    value: z.number().finite(),
    unit: z.string().min(1),
    recordedAt: z.string().datetime({ offset: true }),
  })
  .strict();

export const telemetrySchema = z
  .object({
    readings: z.array(readingSchema).min(1).max(env.MAX_BATCH_SIZE),
  })
  .strict();

export async function authenticateDevice(deviceId: string, authorization?: string) {
  const device = await database.device.findUnique({ where: { deviceId } });
  const secret = authorization?.startsWith('Bearer ') ? authorization.slice(7) : '';
  if (
    !device ||
    !secret ||
    !device.isActive ||
    !(await bcrypt.compare(secret, device.secretHash))
  ) {
    throw new AppError(
      401,
      'DEVICE_UNAUTHENTICATED',
      'Valid active device credentials are required',
    );
  }
  return device.id;
}

function breached(operator: 'GT' | 'GTE' | 'LT' | 'LTE', value: number, threshold: number) {
  switch (operator) {
    case 'GT':
      return value > threshold;
    case 'GTE':
      return value >= threshold;
    case 'LT':
      return value < threshold;
    case 'LTE':
      return value <= threshold;
  }
}

export async function ingest(
  deviceId: string,
  key: string,
  input: z.infer<typeof telemetrySchema>,
) {
  const readings = input.readings.map((reading) => ({
    parameter: reading.parameter,
    value: reading.value,
    unit: reading.unit,
    recordedAt: new Date(reading.recordedAt).toISOString(),
  }));
  const payloadHash = createHash('sha256').update(JSON.stringify(readings)).digest('hex');
  const existingResult = (batch: {
    payloadHash: string;
    acceptedCount: number;
    receivedAt: Date;
    id: string;
  }) => {
    if (batch.payloadHash !== payloadHash) {
      throw new AppError(
        409,
        'IDEMPOTENCY_CONFLICT',
        'Idempotency key was already used with a different payload',
      );
    }
    return {
      batchId: batch.id,
      acceptedCount: batch.acceptedCount,
      receivedAt: batch.receivedAt,
      duplicate: true,
    };
  };

  let createdAlertCount = 0;
  try {
    const result = await database.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Device" WHERE id = ${deviceId} FOR UPDATE`;
        const device = await tx.device.findUnique({ where: { id: deviceId } });
        if (!device?.isActive)
          throw new AppError(
            401,
            'DEVICE_UNAUTHENTICATED',
            'Valid active device credentials are required',
          );
        const receivedAt = new Date();
        const markSeen = async () => {
          const lastSeenAt =
            device.lastSeenAt && device.lastSeenAt > receivedAt ? device.lastSeenAt : receivedAt;
          await tx.device.update({ where: { id: deviceId }, data: { lastSeenAt } });
          await tx.alert.updateMany({
            where: { deviceId, type: 'DEVICE_OFFLINE', status: { in: ['ACTIVE', 'ACKNOWLEDGED'] } },
            data: { status: 'RESOLVED', resolvedAt: receivedAt },
          });
        };
        const existing = await tx.telemetryBatch.findUnique({
          where: { deviceId_idempotencyKey: { deviceId, idempotencyKey: key } },
        });
        if (existing) {
          const result = existingResult(existing);
          await markSeen();
          return result;
        }
        const parameters = await tx.parameter.findMany({
          where: { name: { in: readings.map((r) => r.parameter) } },
        });
        const parametersByName = new Map(parameters.map((p) => [p.name, p]));
        for (const [index, reading] of readings.entries()) {
          const parameter = parametersByName.get(reading.parameter);
          if (!parameter)
            throw new AppError(422, 'INVALID_READING', `Reading ${index}: unsupported parameter`);
          if (reading.unit !== parameter.canonicalUnit)
            throw new AppError(422, 'INVALID_READING', `Reading ${index}: unsupported unit`);
          if (reading.value < parameter.minimumValue || reading.value > parameter.maximumValue)
            throw new AppError(
              422,
              'INVALID_READING',
              `Reading ${index}: value outside allowed range`,
            );
          const recordedAt = new Date(reading.recordedAt).getTime();
          if (recordedAt > receivedAt.getTime() + env.FUTURE_TOLERANCE_SECONDS * 1000)
            throw new AppError(
              422,
              'INVALID_READING',
              `Reading ${index}: timestamp is too far in the future`,
            );
          if (recordedAt < receivedAt.getTime() - env.RETENTION_DAYS * 86400_000)
            throw new AppError(
              422,
              'INVALID_READING',
              `Reading ${index}: timestamp exceeds retention window`,
            );
        }
        const batch = await tx.telemetryBatch.create({
          data: {
            deviceId,
            idempotencyKey: key,
            payloadHash,
            acceptedCount: readings.length,
            receivedAt,
          },
        });
        const ordered = [...readings].sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
        for (const reading of ordered) {
          const parameter = parametersByName.get(reading.parameter)!;
          const latest = await tx.reading.findFirst({
            where: { deviceId, parameterId: parameter.id },
            orderBy: { recordedAt: 'desc' },
            select: { recordedAt: true },
          });
          const recordedAt = new Date(reading.recordedAt);
          await tx.reading.create({
            data: {
              deviceId,
              parameterId: parameter.id,
              value: reading.value,
              unit: reading.unit,
              recordedAt,
              receivedAt,
            },
          });
          if (latest && recordedAt < latest.recordedAt) continue;
          const rules = await tx.alertRule.findMany({
            where: { deviceId, parameterId: parameter.id, isActive: true },
          });
          for (const rule of rules) {
            const unresolved: Prisma.AlertWhereInput = {
              deviceId,
              alertRuleId: rule.id,
              status: { in: ['ACTIVE', 'ACKNOWLEDGED'] },
            };
            if (breached(rule.operator, reading.value, rule.thresholdValue)) {
              if (!(await tx.alert.findFirst({ where: unresolved }))) {
                await tx.alert.create({
                  data: {
                    deviceId,
                    alertRuleId: rule.id,
                    type: 'THRESHOLD_BREACH',
                    severity: rule.severity,
                    message: `Threshold rule ${rule.name} breached`,
                    triggeredValue: reading.value,
                    triggeredAt: recordedAt,
                  },
                });
                createdAlertCount += 1;
              }
            } else {
              await tx.alert.updateMany({
                where: unresolved,
                data: { status: 'RESOLVED', resolvedAt: receivedAt },
              });
            }
          }
        }
        await markSeen();
        return {
          batchId: batch.id,
          acceptedCount: batch.acceptedCount,
          receivedAt: batch.receivedAt,
          duplicate: false,
        };
      },
      { timeout: 30000 },
    );
    if (createdAlertCount > 0) {
      logger.info({ deviceId, count: createdAlertCount }, 'Threshold alerts created');
    }
    logger.info(
      { deviceId, batchId: result.batchId, duplicate: result.duplicate },
      'Telemetry processed',
    );
    return result;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      const existing = await database.telemetryBatch.findUnique({
        where: { deviceId_idempotencyKey: { deviceId, idempotencyKey: key } },
      });
      if (existing) return existingResult(existing);
    }
    logger.warn(
      { deviceId, errorType: error instanceof AppError ? error.code : 'INTERNAL_ERROR' },
      'Telemetry rejected',
    );
    throw error;
  }
}
