import { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';
import { AppError } from './app-error';
import { logger } from '../config/logger';

export const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
  if (error instanceof ZodError) {
    res.status(400).json({
      success: false,
      error: {
        code: 'INVALID_REQUEST',
        message: 'Request validation failed',
        details: error.flatten(),
      },
    });
    return;
  }
  if (error instanceof AppError) {
    res
      .status(error.status)
      .json({ success: false, error: { code: error.code, message: error.message } });
    return;
  }
  if (error?.type === 'entity.parse.failed' || error?.type === 'entity.too.large') {
    res.status(error.type === 'entity.too.large' ? 413 : 400).json({
      success: false,
      error: { code: 'INVALID_BODY', message: 'Request body is invalid or too large' },
    });
    return;
  }
  logger.error({ errorType: error?.constructor?.name }, 'Unhandled request error');
  res.status(500).json({
    success: false,
    error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' },
  });
};
