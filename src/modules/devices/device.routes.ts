import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { asyncHandler } from '../../common/async-handler';
import { authenticateUser, requireAdmin } from '../../common/authenticate-user';
import { getReadings } from '../readings/reading.controller';
import { submitTelemetry } from '../telemetry/telemetry.controller';
import * as deviceController from './device.controller';

export const deviceRouter = Router();

const telemetryLimiter = rateLimit({
  windowMs: 60_000,
  limit: 120,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) =>
    res
      .status(429)
      .json({ success: false, error: { code: 'RATE_LIMITED', message: 'Too many requests' } }),
});

deviceRouter.post('/:deviceId/telemetry', telemetryLimiter, asyncHandler(submitTelemetry));

deviceRouter.use(authenticateUser);
deviceRouter.post('/', requireAdmin, asyncHandler(deviceController.createDevice));
deviceRouter.get('/', asyncHandler(deviceController.listDevices));
deviceRouter.get('/:deviceId', asyncHandler(deviceController.getDevice));
deviceRouter.patch('/:deviceId', requireAdmin, asyncHandler(deviceController.updateDevice));
deviceRouter.get('/:deviceId/readings', asyncHandler(getReadings));
