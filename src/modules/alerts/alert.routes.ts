import { Router } from 'express';
import { asyncHandler } from '../../common/async-handler';
import { authenticateUser, requireAdmin } from '../../common/authenticate-user';
import * as alertController from './alert.controller';

export const alertRouter = Router();

alertRouter.use(authenticateUser);
alertRouter.post('/alert-rules', requireAdmin, asyncHandler(alertController.createRule));
alertRouter.get('/alert-rules', asyncHandler(alertController.listRules));
alertRouter.get('/alerts', asyncHandler(alertController.listAlerts));
alertRouter.patch('/alerts/:alertId/acknowledge', asyncHandler(alertController.acknowledgeAlert));
alertRouter.patch('/alerts/:alertId/resolve', asyncHandler(alertController.resolveAlert));
