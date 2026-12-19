import { z } from 'zod';

const DEV_DEFAULT_JWT_SECRET =
  'dev-only-insecure-jwt-secret-change-in-production';
const DEV_DEFAULT_OAUTH_TICKET_SECRET =
  'dev-only-insecure-oauth-ticket-secret-change-in-production';

export const envSchema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    HOST: z.string().default('127.0.0.1'),
    DATABASE_URL: z.string().url(),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace'])
      .default('info'),
    OTEL_SERVICE_NAME: z.string().default('nuzulna-backend'),
    OTEL_EXPORTER_OTLP_ENDPOINT: z
      .string()
      .url()
      .optional()
      .or(z.literal('').transform(() => undefined)),
    DB_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
    DB_POOL_IDLE_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .min(1000)
      .max(300000)
      .default(10000),
    DB_POOL_CONNECTION_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .min(1000)
      .max(60000)
      .default(10000),
    VERIFICATION_OTP_TTL_MINUTES: z.coerce
      .number()
      .int()
      .min(1)
      .max(1440)
      .default(15),
    JWT_SECRET: z
      .string()
      .min(32, 'JWT_SECRET must be at least 32 characters.')
      .default(DEV_DEFAULT_JWT_SECRET),
    JWT_ACCESS_TTL_MINUTES: z.coerce
      .number()
      .int()
      .min(1)
      .max(1440)
      .default(15),
    SESSION_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(30),
    LOGIN_MAX_FAILED_ATTEMPTS: z.coerce
      .number()
      .int()
      .min(1)
      .max(20)
      .default(5),
    LOGIN_LOCK_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),
    GOOGLE_CLIENT_IDS: z
      .string()
      .optional()
      .transform((value) =>
        !value
          ? []
          : value
              .split(',')
              .map((id) => id.trim())
              .filter((id) => id.length > 0),
      ),
    OAUTH_TICKET_SECRET: z
      .string()
      .min(32, 'OAUTH_TICKET_SECRET must be at least 32 characters.')
      .default(DEV_DEFAULT_OAUTH_TICKET_SECRET),
    OAUTH_TICKET_TTL_MINUTES: z.coerce
      .number()
      .int()
      .min(1)
      .max(60)
      .default(10),
    PENDING_ACCOUNT_TTL_DAYS: z.coerce
      .number()
      .int()
      .min(1)
      .max(365)
      .default(7),
    CRON_SECRET: z
      .string()
      .trim()
      .min(16, 'CRON_SECRET must be at least 16 characters.')
      .optional()
      .or(z.literal('').transform(() => undefined)),
    FRONTEND_URL: z.string().url().default('http://localhost:5173'),
    CLOUDINARY_CLOUD_NAME: z
      .string()
      .trim()
      .min(1)
      .optional()
      .or(z.literal('').transform(() => undefined)),
    CLOUDINARY_API_KEY: z
      .string()
      .trim()
      .min(1)
      .optional()
      .or(z.literal('').transform(() => undefined)),
    CLOUDINARY_API_SECRET: z
      .string()
      .trim()
      .min(1)
      .optional()
      .or(z.literal('').transform(() => undefined)),
    CLOUDINARY_BASE_FOLDER: z
      .string()
      .trim()
      .min(1)
      .regex(
        /^[a-zA-Z0-9/_-]+$/,
        'CLOUDINARY_BASE_FOLDER must contain only letters, numbers, slashes, underscores, or hyphens.',
      )
      .default('nuzulna'),
    UPLOAD_MAX_FILE_SIZE_MB: z.coerce.number().int().min(1).max(20).default(5),
    MAIL_HOST: z
      .string()
      .trim()
      .min(1)
      .optional()
      .or(z.literal('').transform(() => undefined)),
    MAIL_PORT: z.coerce.number().int().min(1).max(65535).default(587),
    MAIL_SECURE: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    MAIL_USER: z
      .string()
      .trim()
      .min(1)
      .optional()
      .or(z.literal('').transform(() => undefined)),
    MAIL_PASS: z
      .string()
      .min(1)
      .optional()
      .or(z.literal('').transform(() => undefined)),
    MAIL_FROM: z
      .string()
      .trim()
      .min(1)
      .default('Nuzulna <no-reply@nuzulna.local>'),
    ABLY_API_KEY: z
      .string()
      .trim()
      .min(1)
      .optional()
      .or(z.literal('').transform(() => undefined)),
    ABLY_CHANNEL_PREFIX: z
      .string()
      .trim()
      .min(1)
      .regex(
        /^[a-zA-Z0-9:_-]+$/,
        'ABLY_CHANNEL_PREFIX must contain only letters, numbers, colons, underscores, or hyphens.',
      )
      .default('nuzulna'),
    ABLY_TOKEN_TTL_SECONDS: z.coerce
      .number()
      .int()
      .min(60)
      .max(86400)
      .default(3600),
    RATE_LIMIT_ENABLED: z
      .enum(['true', 'false'])
      .optional()
      .transform((value) =>
        value === undefined ? undefined : value === 'true',
      ),
    RATE_LIMIT_TTL_SECONDS: z.coerce
      .number()
      .int()
      .min(1)
      .max(3600)
      .default(60),
    RATE_LIMIT_LIMIT: z.coerce.number().int().min(1).max(10000).default(100),
    RATE_LIMIT_SHORT_TTL_SECONDS: z.coerce
      .number()
      .int()
      .min(1)
      .max(600)
      .default(10),
    RATE_LIMIT_SHORT_LIMIT: z.coerce
      .number()
      .int()
      .min(1)
      .max(1000)
      .default(20),
    TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(0),
  })
  .superRefine((data, ctx) => {
    if (
      data.NODE_ENV === 'production' &&
      data.JWT_SECRET === DEV_DEFAULT_JWT_SECRET
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['JWT_SECRET'],
        message: 'JWT_SECRET must be explicitly configured in production.',
      });
    }

    if (
      data.NODE_ENV === 'production' &&
      data.OAUTH_TICKET_SECRET === DEV_DEFAULT_OAUTH_TICKET_SECRET
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['OAUTH_TICKET_SECRET'],
        message:
          'OAUTH_TICKET_SECRET must be explicitly configured in production.',
      });
    }

    if (
      data.NODE_ENV === 'production' &&
      data.OAUTH_TICKET_SECRET === data.JWT_SECRET
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['OAUTH_TICKET_SECRET'],
        message:
          'OAUTH_TICKET_SECRET must be different from JWT_SECRET in production.',
      });
    }

    if (data.NODE_ENV === 'production' && data.MAIL_HOST === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['MAIL_HOST'],
        message: 'MAIL_HOST must be explicitly configured in production.',
      });
    }

    const cloudinaryFields = [
      ['CLOUDINARY_CLOUD_NAME', data.CLOUDINARY_CLOUD_NAME],
      ['CLOUDINARY_API_KEY', data.CLOUDINARY_API_KEY],
      ['CLOUDINARY_API_SECRET', data.CLOUDINARY_API_SECRET],
    ] as const;
    const configuredCount = cloudinaryFields.filter(
      ([, value]) => value !== undefined,
    ).length;

    if (configuredCount > 0 && configuredCount < cloudinaryFields.length) {
      for (const [key, value] of cloudinaryFields) {
        if (value === undefined) {
          ctx.addIssue({
            code: 'custom',
            path: [key],
            message: `${key} is required when Cloudinary is partially configured.`,
          });
        }
      }
    }

    if ((data.MAIL_USER !== undefined) !== (data.MAIL_PASS !== undefined)) {
      const missingKey =
        data.MAIL_USER === undefined ? 'MAIL_USER' : 'MAIL_PASS';
      ctx.addIssue({
        code: 'custom',
        path: [missingKey],
        message: `${missingKey} is required when SMTP authentication is partially configured.`,
      });
    }
  });

export type EnvConfig = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): EnvConfig {
  const result = envSchema.safeParse(config);
  if (!result.success) {
    const formatted = result.error.issues
      .map((issue) => `  - [${issue.path.join('.')}] ${issue.message}`)
      .join('\n');
    throw new Error(`Environment validation failed:\n${formatted}`);
  }
  return result.data;
}
