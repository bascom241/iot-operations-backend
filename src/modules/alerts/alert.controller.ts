import { RequestHandler } from 'express';
import { z } from 'zod';
import { pagination, paginationSchema } from '../../common/pagination';
import * as alerts from './alert.service';

export const createRule: RequestHandler = async (req, res) => {
  const rule = await alerts.createRule(alerts.ruleSchema.parse(req.body));
  res.status(201).json({ success: true, data: rule });
};

export const listRules: RequestHandler = async (req, res) => {
  const query = paginationSchema.parse(req.query);
  const result = await alerts.listRules(query.page, query.pageSize);
  res.json({
    success: true,
    data: result.rules,
    pagination: pagination(query.page, query.pageSize, result.total),
  });
};

export const listAlerts: RequestHandler = async (req, res) => {
  const query = paginationSchema
    .extend({
      status: z.enum(['ACTIVE', 'ACKNOWLEDGED', 'RESOLVED']).optional(),
      severity: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).optional(),
    })
    .parse(req.query);
  const result = await alerts.listAlerts(query.page, query.pageSize, query.status, query.severity);
  res.json({
    success: true,
    data: result.alerts,
    pagination: pagination(query.page, query.pageSize, result.total),
  });
};

export const acknowledgeAlert: RequestHandler = async (req, res) => {
  const alert = await alerts.transitionAlert(req.params.alertId, 'acknowledge');
  res.json({ success: true, data: alert });
};

export const resolveAlert: RequestHandler = async (req, res) => {
  const alert = await alerts.transitionAlert(req.params.alertId, 'resolve');
  res.json({ success: true, data: alert });
};
