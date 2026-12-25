import { randomBytes } from 'crypto';
import bcrypt from 'bcryptjs';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { database } from '../../config/database';
import { AppError } from '../../common/app-error';
import { logger } from '../../config/logger';
import { deviceStatus } from './device-status';

const fields = {
  id: true,
  deviceId: true,
  name: true,
  site: true,
  location: true,
  metadata: true,
  isActive: true,
  lastSeenAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

const deviceFields = {
  name: z.string().trim().min(1).max(100),
  site: z.string().trim().min(1).max(200).optional(),
  location: z.string().trim().min(1).max(200).optional(),
  metadata: z.record(z.unknown()).optional(),
};

export const createSchema = z
  .object({ deviceId: z.string().trim().min(1).max(100), ...deviceFields })
  .refine((v) => v.site || v.location, 'A site or location is required');
export const updateSchema = z
  .object({ ...deviceFields, isActive: z.boolean().optional() })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'At least one field is required');

export async function createDevice(input: z.infer<typeof createSchema>) {
  const secret = randomBytes(32).toString('base64url');
  const secretHash = await bcrypt.hash(secret, 12);
  try {
    const device = await database.device.create({
      data: {
        ...input,
        metadata: input.metadata as Prisma.InputJsonObject | undefined,
        secretHash,
      },
      select: fields,
    });
    logger.info({ deviceId: device.deviceId }, 'Device registered');
    return { device: { ...device, status: deviceStatus(device.lastSeenAt) }, secret };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new AppError(409, 'DEVICE_EXISTS', 'Device identifier already exists');
    }
    throw error;
  }
}

export async function getDevice(deviceId: string) {
  const device = await database.device.findUnique({ where: { deviceId }, select: fields });
  if (!device) throw new AppError(404, 'DEVICE_NOT_FOUND', 'The requested device was not found');
  return { ...device, status: deviceStatus(device.lastSeenAt) };
}

export async function listDevices(page: number, pageSize: number, isActive?: boolean) {
  const where = { isActive };
  const [devices, total] = await database.$transaction([
    database.device.findMany({
      where,
      select: fields,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    database.device.count({ where }),
  ]);
  return {
    devices: devices.map((device) => ({ ...device, status: deviceStatus(device.lastSeenAt) })),
    total,
  };
}

export async function updateDevice(deviceId: string, input: z.infer<typeof updateSchema>) {
  await getDevice(deviceId);
  const device = await database.device.update({
    where: { deviceId },
    data: { ...input, metadata: input.metadata as Prisma.InputJsonObject | undefined },
    select: fields,
  });
  return { ...device, status: deviceStatus(device.lastSeenAt) };
}
