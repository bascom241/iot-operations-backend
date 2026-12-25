import { Router } from 'express';
import { asyncHandler } from '../../common/async-handler';
import { authenticateUser } from '../../common/authenticate-user';
import { summary } from './dashboard.controller';

export const dashboardRouter = Router();

dashboardRouter.get('/summary', authenticateUser, asyncHandler(summary));
