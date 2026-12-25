import 'dotenv/config';
import { z } from 'zod';

const schema = z
  .object({
    DATABASE_URL: z.string().url(),
    JWT_SECRET: z.string().min(32),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    CORS_ORIGIN: z.string().url(),
    MAX_BATCH_SIZE: z.coerce.number().int().positive().default(100),
    FUTURE_TOLERANCE_SECONDS: z.coerce.number().int().nonnegative().default(300),
    RETENTION_DAYS: z.coerce.number().int().positive().default(30),
    ONLINE_MINUTES: z.coerce.number().positive().default(5),
    OFFLINE_MINUTES: z.coerce.number().positive().default(15),
  })
  .refine((value) => value.OFFLINE_MINUTES > value.ONLINE_MINUTES, {
    message: 'OFFLINE_MINUTES must be greater than ONLINE_MINUTES',
  });

export const env = schema.parse(process.env);
