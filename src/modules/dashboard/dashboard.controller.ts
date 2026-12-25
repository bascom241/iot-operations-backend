import { RequestHandler } from 'express';
import { getSummary } from './dashboard.service';

export const summary: RequestHandler = async (_req, res) => {
  res.json({ success: true, data: await getSummary() });
};
