import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { AppError } from './common/app-error';
import { errorHandler } from './common/error-handler';
import { database } from './config/database';
import { env } from './config/env';
import { docsRouter } from './docs/docs.routes';
import { authRouter } from './modules/auth/auth.routes';
import { deviceRouter } from './modules/devices/device.routes';
import { alertRouter } from './modules/alerts/alert.routes';
import { dashboardRouter } from './modules/dashboard/dashboard.routes';

export const app = express();
app.use(helmet());
app.use(cors({ origin: env.CORS_ORIGIN }));
app.use(express.json({ limit: '256kb' }));
app.get('/health', async (_req, res) => {
  try {
    await database.$queryRaw`SELECT 1`;
    res.json({ success: true, database: 'available' });
  } catch {
    res.status(503).json({
      success: false,
      error: { code: 'DATABASE_UNAVAILABLE', message: 'Database is unavailable' },
    });
  }
});
app.use(docsRouter);
app.use('/api/v1/auth', authRouter);
app.use('/api/v1/devices', deviceRouter);
app.use('/api/v1', alertRouter);
app.use('/api/v1/dashboard', dashboardRouter);
app.use((_req, _res, next) => next(new AppError(404, 'NOT_FOUND', 'Route not found')));
app.use(errorHandler);
