import cron from 'node-cron';
import { database } from '../config/database';
import { env } from '../config/env';
import { logger } from '../config/logger';

let running = false;

export async function checkOfflineDevices(now = new Date()) {
  if (running) return;
  running = true;
  try {
    const cutoff = new Date(now.getTime() - env.OFFLINE_MINUTES * 60_000);
    const devices = await database.device.findMany({
      where: { isActive: true, OR: [{ lastSeenAt: null }, { lastSeenAt: { lt: cutoff } }] },
      select: { id: true },
    });
    for (const device of devices) {
      const created = await database.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Device" WHERE id = ${device.id} FOR UPDATE`;
        const current = await tx.device.findUnique({ where: { id: device.id } });
        if (!current?.isActive || (current.lastSeenAt && current.lastSeenAt >= cutoff))
          return false;
        const alert = await tx.alert.findFirst({
          where: {
            deviceId: device.id,
            type: 'DEVICE_OFFLINE',
            status: { in: ['ACTIVE', 'ACKNOWLEDGED'] },
          },
        });
        if (alert) return false;
        await tx.alert.create({
          data: {
            deviceId: device.id,
            type: 'DEVICE_OFFLINE',
            severity: 'HIGH',
            message: 'Device is offline',
            triggeredAt: now,
          },
        });
        return true;
      });
      if (created) logger.info({ deviceId: device.id }, 'Offline device detected');
    }
  } finally {
    running = false;
  }
}

export function startOfflineJob() {
  return cron.schedule('* * * * *', () => {
    checkOfflineDevices().catch(() => logger.error('Offline device check failed'));
  });
}
