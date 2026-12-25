import { RequestHandler } from 'express';
import { pagination } from '../../common/pagination';
import { listReadings, readingQuery } from './reading.service';

export const getReadings: RequestHandler = async (req, res) => {
  const query = readingQuery.parse(req.query);
  const result = await listReadings(req.params.deviceId, query);
  res.json({
    success: true,
    data: result.readings,
    pagination: pagination(query.page, query.pageSize, result.total),
  });
};
