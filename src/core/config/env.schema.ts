import { config as loadDotenv } from 'dotenv';
import { z } from 'zod';

const booleanStringSchema = z.union([z.boolean(), z.string()]).transform((val, ctx) => {
  if (typeof val === 'boolean') {
    return val;
  }
  const normalized = val.trim().toLowerCase();
  if (normalized === 'true' || normalized === '1') {
    return true;
  }
  if (normalized === 'false' || normalized === '0') {
    return false;
  }
  ctx.addIssue({
    code: z.ZodIssueCode.custom,
    message: `Expected boolean string ("true" | "false"), received "${val}"`,
  });
  return z.NEVER;
});

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().trim().min(1).default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  API_PREFIX: z
    .string()
    .trim()
    .min(1)
    .default('api/v1')
    .transform((value) => value.replace(/^\/+|\/+$/g, ''))
    .refine((value) => value.length > 0, {
      message: 'API_PREFIX must contain at least one path segment',
    }),
  DB_PATH: z.string().trim().min(1).default('./data/hmb360.sqlite'),
  MOCK_ASSETS_DIR: z.string().trim().min(1).default('../hmb_360/assets/mock'),
  DB_AUTO_BOOTSTRAP: booleanStringSchema.default(true),
  AUTH_MODE: z.enum(['accept_any_token', 'jwt']).default('accept_any_token'),
  ALLOW_DEV_ROLE_HEADERS: booleanStringSchema.default(true),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),
  CORS_ORIGINS: z
    .string()
    .trim()
    .min(1)
    .default('*')
    .refine(
      (value) =>
        value === '*' ||
        value
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean).length > 0,
      {
        message: 'CORS_ORIGINS must be "*" or a comma-separated list of origins',
      },
    ),
  THROTTLE_TTL_MS: z.coerce.number().int().min(1000).default(60_000),
  THROTTLE_LIMIT: z.coerce.number().int().min(1).default(120),
  BODY_LIMIT: z.string().trim().min(1).default('1mb'),
  SWAGGER_ENABLED: booleanStringSchema.default(true),
});

export type EnvConfig = z.infer<typeof envSchema>;

export function parseCorsOrigins(raw: string): true | string[] {
  const trimmed = raw.trim();
  if (trimmed === '*') {
    return true;
  }
  return trimmed
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

export function parseEnv(rawEnv: Record<string, string | undefined>): EnvConfig {
  const parsed = envSchema.safeParse(rawEnv);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  return parsed.data;
}

export function loadEnv(options?: { envFilePath?: string; override?: boolean }): EnvConfig {
  loadDotenv({
    path: options?.envFilePath,
    override: options?.override ?? false,
  });
  return parseEnv(process.env);
}
