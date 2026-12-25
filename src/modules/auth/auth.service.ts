import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { AppError } from '../../common/app-error';
import { database } from '../../config/database';
import { env } from '../../config/env';
import { logger } from '../../config/logger';
import { loginSchema, registerSchema } from './auth.schema';

export async function register(input: z.infer<typeof registerSchema>) {
  const passwordHash = await bcrypt.hash(input.password, 12);

  try {
    return await database.user.create({
      data: { name: input.name, email: input.email, passwordHash },
      select: { id: true, name: true, email: true, role: true, createdAt: true },
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new AppError(409, 'EMAIL_EXISTS', 'Email is already registered');
    }
    throw error;
  }
}

export async function login(input: z.infer<typeof loginSchema>) {
  const user = await database.user.findUnique({ where: { email: input.email } });
  const valid = user && user.isActive && (await bcrypt.compare(input.password, user.passwordHash));

  if (!valid || !user) {
    logger.info('Login failed');
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }

  const token = jwt.sign({ sub: user.id }, env.JWT_SECRET, { expiresIn: '1h' });
  logger.info({ userId: user.id }, 'Login succeeded');
  return { token, user: { id: user.id, name: user.name, email: user.email, role: user.role } };
}
