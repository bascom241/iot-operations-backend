import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { Role } from '@prisma/client';
import { database } from '../config/database';
import { env } from '../config/env';
import { AppError } from './app-error';

export type UserRequest = Request & { user?: { id: string; role: Role } };

export async function authenticateUser(req: UserRequest, _res: Response, next: NextFunction) {
  try {
    const authorization = req.header('authorization');
    if (!authorization?.startsWith('Bearer ')) throw new Error('Missing token');
    const payload = jwt.verify(authorization.slice(7), env.JWT_SECRET);
    if (typeof payload === 'string' || typeof payload.sub !== 'string')
      throw new Error('Invalid token');
    const user = await database.user.findUnique({ where: { id: payload.sub } });
    if (!user?.isActive) throw new Error('Inactive user');
    req.user = { id: user.id, role: user.role };
    next();
  } catch (error) {
    if (
      error instanceof jwt.JsonWebTokenError ||
      (error instanceof Error &&
        ['Missing token', 'Invalid token', 'Inactive user'].includes(error.message))
    ) {
      next(new AppError(401, 'UNAUTHENTICATED', 'Valid user authentication is required'));
      return;
    }
    next(error);
  }
}

export function requireAdmin(req: UserRequest, _res: Response, next: NextFunction) {
  if (req.user?.role !== 'ADMIN') {
    next(new AppError(403, 'FORBIDDEN', 'Administrator access is required'));
    return;
  }
  next();
}
