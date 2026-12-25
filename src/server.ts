import { app } from './app';
import { env } from './config/env';
import { database } from './config/database';
import { logger } from './config/logger';
import { startOfflineJob } from './jobs/offline-device.job';

async function start() {
  await database.$connect();
  startOfflineJob();
  app.listen(env.PORT, () => logger.info({ port: env.PORT }, 'API listening'));
}

start().catch(() => {
  logger.error('Database connection failed');
  process.exitCode = 1;
});
