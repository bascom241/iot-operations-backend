import { env } from '../../config/env';

export function deviceStatus(
  lastSeenAt: Date | null,
  now = new Date(),
): 'ONLINE' | 'STALE' | 'OFFLINE' {
  if (!lastSeenAt) return 'OFFLINE';
  const elapsed = now.getTime() - lastSeenAt.getTime();
  if (elapsed <= env.ONLINE_MINUTES * 60_000) return 'ONLINE';
  if (elapsed <= env.OFFLINE_MINUTES * 60_000) return 'STALE';
  return 'OFFLINE';
}
