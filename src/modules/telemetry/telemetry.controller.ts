import { RequestHandler } from 'express';
import { z } from 'zod';
import { authenticateDevice, ingest, telemetrySchema } from './telemetry.service';

export const submitTelemetry: RequestHandler = async (req, res) => {
  const deviceId = await authenticateDevice(req.params.deviceId, req.header('authorization'));
  const key = z.string().trim().min(1).max(200).parse(req.header('idempotency-key'));
  const input = telemetrySchema.parse(req.body);
  const result = await ingest(deviceId, key, input);
  res.status(result.duplicate ? 200 : 201).json({ success: true, data: result });
};
