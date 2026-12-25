import { z } from 'zod';
import { database } from '../../config/database';
import { AppError } from '../../common/app-error';
import { paginationSchema } from '../../common/pagination';

export const readingQuery = paginationSchema
  .extend({
    parameter: z.string().min(1).optional(),
    start: z.string().datetime({ offset: true }).optional(),
    end: z.string().datetime({ offset: true }).optional(),
    order: z.enum(['asc', 'desc']).default('desc'),
  })
  .refine(
    (q) => !q.start || !q.end || new Date(q.start) <= new Date(q.end),
    'start must not be after end',
  );

export async function listReadings(deviceId: string, query: z.infer<typeof readingQuery>) {
  const device = await database.device.findUnique({ where: { deviceId }, select: { id: true } });
  if (!device) throw new AppError(404, 'DEVICE_NOT_FOUND', 'The requested device was not found');
  const where = {
    deviceId: device.id,
    parameter: query.parameter ? { name: query.parameter } : undefined,
    recordedAt: {
      gte: query.start ? new Date(query.start) : undefined,
      lte: query.end ? new Date(query.end) : undefined,
    },
  };
  const [readings, total] = await database.$transaction([
    database.reading.findMany({
      where,
      include: { parameter: { select: { name: true } } },
      orderBy: [{ recordedAt: query.order }, { id: query.order }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
    database.reading.count({ where }),
  ]);
  return { readings, total };
}
