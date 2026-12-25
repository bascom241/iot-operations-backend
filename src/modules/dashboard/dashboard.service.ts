import { database } from '../../config/database';
import { env } from '../../config/env';

export async function getSummary(now = new Date()) {
  const onlineCutoff = new Date(now.getTime() - env.ONLINE_MINUTES * 60_000);
  const offlineCutoff = new Date(now.getTime() - env.OFFLINE_MINUTES * 60_000);
  const [
    totalActiveDevices,
    onlineDevices,
    staleDevices,
    offlineDevices,
    activeAlerts,
    acknowledgedAlerts,
    alertingDevices,
  ] = await database.$transaction(
    [
      database.device.count({ where: { isActive: true } }),
      database.device.count({ where: { isActive: true, lastSeenAt: { gte: onlineCutoff } } }),
      database.device.count({
        where: { isActive: true, lastSeenAt: { lt: onlineCutoff, gte: offlineCutoff } },
      }),
      database.device.count({
        where: {
          isActive: true,
          OR: [{ lastSeenAt: null }, { lastSeenAt: { lt: offlineCutoff } }],
        },
      }),
      database.alert.count({ where: { status: 'ACTIVE' } }),
      database.alert.count({ where: { status: 'ACKNOWLEDGED' } }),
      database.$queryRaw<
        Array<{ count: bigint }>
      >`SELECT COUNT(DISTINCT a."deviceId") AS count FROM "Alert" a JOIN "Device" d ON d.id = a."deviceId" WHERE d."isActive" = true AND a.status IN ('ACTIVE', 'ACKNOWLEDGED')`,
    ],
    { isolationLevel: 'RepeatableRead' },
  );
  return {
    totalActiveDevices,
    onlineDevices,
    staleDevices,
    offlineDevices,
    devicesWithActiveAlerts: Number(alertingDevices[0].count),
    totalActiveAlerts: activeAlerts,
    totalAcknowledgedAlerts: acknowledgedAlerts,
  };
}
