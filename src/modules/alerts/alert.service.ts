import { z } from 'zod';
import { database } from '../../config/database';
import { AppError } from '../../common/app-error';

export const ruleSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    deviceId: z.string().min(1),
    parameter: z.string().min(1),
    operator: z.enum(['GT', 'GTE', 'LT', 'LTE']),
    thresholdValue: z.number().finite(),
    severity: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']),
    isActive: z.boolean().default(true),
  })
  .strict();

export async function createRule(input: z.infer<typeof ruleSchema>) {
  const [device, parameter] = await Promise.all([
    database.device.findUnique({ where: { deviceId: input.deviceId } }),
    database.parameter.findUnique({ where: { name: input.parameter } }),
  ]);
  if (!device) throw new AppError(404, 'DEVICE_NOT_FOUND', 'The requested device was not found');
  if (!parameter) throw new AppError(422, 'INVALID_PARAMETER', 'The parameter is not supported');
  return database.alertRule.create({
    data: {
      name: input.name,
      deviceId: device.id,
      parameterId: parameter.id,
      operator: input.operator,
      thresholdValue: input.thresholdValue,
      severity: input.severity,
      isActive: input.isActive,
    },
    include: { device: { select: { deviceId: true } }, parameter: { select: { name: true } } },
  });
}

export async function listRules(page: number, pageSize: number) {
  const [rules, total] = await database.$transaction([
    database.alertRule.findMany({
      include: { device: { select: { deviceId: true } }, parameter: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    database.alertRule.count(),
  ]);
  return { rules, total };
}

export async function listAlerts(
  page: number,
  pageSize: number,
  status?: 'ACTIVE' | 'ACKNOWLEDGED' | 'RESOLVED',
  severity?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL',
) {
  const where = { status, severity };
  const [alerts, total] = await database.$transaction([
    database.alert.findMany({
      where,
      include: { device: { select: { deviceId: true, name: true } } },
      orderBy: { triggeredAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    database.alert.count({ where }),
  ]);
  return { alerts, total };
}

export async function transitionAlert(id: string, action: 'acknowledge' | 'resolve') {
  const now = new Date();
  const result = await database.alert.updateMany({
    where: { id, status: action === 'acknowledge' ? 'ACTIVE' : { in: ['ACTIVE', 'ACKNOWLEDGED'] } },
    data:
      action === 'acknowledge'
        ? { status: 'ACKNOWLEDGED', acknowledgedAt: now }
        : { status: 'RESOLVED', resolvedAt: now },
  });
  if (!result.count) {
    const exists = await database.alert.findUnique({ where: { id }, select: { id: true } });
    if (!exists) throw new AppError(404, 'ALERT_NOT_FOUND', 'The requested alert was not found');
    throw new AppError(
      409,
      'INVALID_ALERT_STATE',
      'Alert cannot be transitioned from its current state',
    );
  }
  return database.alert.findUniqueOrThrow({ where: { id } });
}
