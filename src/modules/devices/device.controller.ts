import { RequestHandler } from 'express';
import { z } from 'zod';
import { pagination, paginationSchema } from '../../common/pagination';
import * as devices from './device.service';

export const createDevice: RequestHandler = async (req, res) => {
  const result = await devices.createDevice(devices.createSchema.parse(req.body));
  res.status(201).json({ success: true, data: result });
};

export const listDevices: RequestHandler = async (req, res) => {
  const query = paginationSchema
    .extend({ isActive: z.enum(['true', 'false']).optional() })
    .parse(req.query);
  const result = await devices.listDevices(
    query.page,
    query.pageSize,
    query.isActive === undefined ? undefined : query.isActive === 'true',
  );
  res.json({
    success: true,
    data: result.devices,
    pagination: pagination(query.page, query.pageSize, result.total),
  });
};

export const getDevice: RequestHandler = async (req, res) => {
  res.json({ success: true, data: await devices.getDevice(req.params.deviceId) });
};

export const updateDevice: RequestHandler = async (req, res) => {
  const input = devices.updateSchema.parse(req.body);
  res.json({ success: true, data: await devices.updateDevice(req.params.deviceId, input) });
};
