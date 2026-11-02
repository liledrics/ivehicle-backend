import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(3000),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32),
  STORAGE_SIGNING_KEY: z.string().min(32),
  // Các mốc thời gian là tham số thử nghiệm, chưa phải SLA (workflow mục 6.1 và 10).
  OFFER_TTL_SECONDS: z.coerce.number().int().positive().default(90),
  TEAM_TTL_SECONDS: z.coerce.number().int().positive().default(30),
  QUOTE_TTL_MINUTES: z.coerce.number().int().positive().default(15),
  ETA_SPEED_KMH: z.coerce.number().positive().default(25),
});

export const env = schema.parse(process.env);
