import { z } from 'zod';

const optionalNonEmptyString = z.preprocess((val) => {
  if (typeof val === 'string' && val.trim() === '') return undefined;
  return val;
}, z.string().min(1).optional());

const optionalBoolean = z.preprocess((val) => {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'string') {
    const normalized = val.trim().toLowerCase();
    if (normalized === 'true' || normalized === '1') return true;
    if (normalized === 'false' || normalized === '0') return false;
    if (normalized === '') return undefined;
  }
  return val;
}, z.boolean().optional());

const postgresUrlSchema = z
  .string({ required_error: 'is required' })
  .min(1, 'is required')
  .refine(
    (value) => value.startsWith('postgres://') || value.startsWith('postgresql://'),
    'must be a valid PostgreSQL connection URL (postgres:// or postgresql://)',
  );

const originsSchema = z
  .string()
  .default('http://localhost:3000')
  .transform((value) =>
    value
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
  )
  .refine((origins) => origins.length > 0, 'must contain at least one allowed origin')
  .refine(
    (origins) =>
      origins.every((origin) => {
        try {
          const parsed = new URL(origin);
          return parsed.protocol === 'http:' || parsed.protocol === 'https:';
        } catch {
          return false;
        }
      }),
    'must contain only valid http(s) origin URLs',
  );

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65_535).default(5000),

  // Neon PostgreSQL (pooled runtime URL + direct migration URL)
  DATABASE_URL: postgresUrlSchema,
  DIRECT_URL: postgresUrlSchema,

  // Better Auth
  BETTER_AUTH_SECRET: z
    .string({ required_error: 'is required' })
    .min(32, 'must be at least 32 characters long'),
  BETTER_AUTH_URL: z.string().url('must be a valid URL').default('http://localhost:5000'),

  // CORS & Frontend
  CORS_ORIGINS: originsSchema,
  FRONTEND_URL: z.string().url('must be a valid URL').optional(),

  // API docs toggle (defaults to true outside production, false in production)
  ENABLE_API_DOCS: optionalBoolean,

  // Session cookie SameSite policy ('lax' for same root domain; 'none' for cross-domain SPA + API)
  COOKIE_SAME_SITE: z.enum(['lax', 'none', 'strict']).default('lax'),

  // Private file storage (local disk MVP; swappable via StorageAdapter)
  STORAGE_DIR: z.string().min(1).default('./storage'),
  MAX_UPLOAD_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .default(10 * 1024 * 1024),

  // Optional Google OAuth (configured in Phase 2)
  GOOGLE_CLIENT_ID: optionalNonEmptyString,
  GOOGLE_CLIENT_SECRET: optionalNonEmptyString,

  // Optional: SMTP Email (configured in Phase 1/2)
  SMTP_HOST: optionalNonEmptyString,
  SMTP_PORT: z.preprocess((val) => {
    if (typeof val === 'string' && val.trim() === '') return undefined;
    return val;
  }, z.coerce.number().int().min(1).max(65_535).optional()),
  SMTP_SECURE: optionalBoolean,
  SMTP_USER: optionalNonEmptyString,
  SMTP_PASS: optionalNonEmptyString,
  SMTP_FROM: optionalNonEmptyString,

  // ASTU Portal Verification (Puppeteer)
  PORTAL_VERIFICATION_MODE: z.enum(['puppeteer', 'mock', 'disabled']).optional(),
  PORTAL_BASE_URL: z.string().url('must be a valid URL').default('https://portal.astu.edu.et'),
  PORTAL_VERIFICATION_PATH: z.string().min(1).default('/pages/student_verification'),
  PORTAL_ID_LOOKUP_PATH: z.string().min(1).default('/estudent/service_requests'),
  PORTAL_NAV_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120_000).default(25_000),
  PORTAL_SELECTOR_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60_000).default(20_000),
  PORTAL_MAX_CONCURRENCY: z.coerce.number().int().min(1).max(10).default(2),
  PORTAL_USER_AGENT: optionalNonEmptyString,
  CHROME_EXECUTABLE_PATH: optionalNonEmptyString,
  VERIFICATION_DEADLINE_HOURS: z.coerce.number().int().min(1).max(720).default(72),
  VERIFICATION_COOLDOWN_SECONDS: z.coerce.number().int().min(0).max(3600).default(30),
  VERIFICATION_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(50).default(10),
  CLEANUP_INTERVAL_MINUTES: z.coerce.number().int().min(1).max(1440).default(60),
  // Gregorian month when the Ethiopian academic year advances (9 = Meskerem / September)
  ACADEMIC_YEAR_ADVANCE_MONTH: z.coerce.number().int().min(1).max(12).default(9),
});

export interface AppEnv {
  NODE_ENV: 'development' | 'test' | 'production';
  isProduction: boolean;
  isDevelopment: boolean;
  isTest: boolean;
  PORT: number;
  DATABASE_URL: string;
  DIRECT_URL: string;
  BETTER_AUTH_SECRET: string;
  BETTER_AUTH_URL: string;
  CORS_ORIGINS: string[];
  FRONTEND_URL: string;
  ENABLE_API_DOCS: boolean;
  COOKIE_SAME_SITE: 'lax' | 'none' | 'strict';
  STORAGE_DIR: string;
  MAX_UPLOAD_BYTES: number;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  SMTP_HOST?: string;
  SMTP_PORT?: number;
  SMTP_SECURE?: boolean;
  SMTP_USER?: string;
  SMTP_PASS?: string;
  SMTP_FROM?: string;
  PORTAL_VERIFICATION_MODE: 'puppeteer' | 'mock' | 'disabled';
  PORTAL_BASE_URL: string;
  PORTAL_VERIFICATION_PATH: string;
  PORTAL_ID_LOOKUP_PATH: string;
  PORTAL_NAV_TIMEOUT_MS: number;
  PORTAL_SELECTOR_TIMEOUT_MS: number;
  PORTAL_MAX_CONCURRENCY: number;
  PORTAL_USER_AGENT?: string;
  CHROME_EXECUTABLE_PATH?: string;
  VERIFICATION_DEADLINE_HOURS: number;
  VERIFICATION_COOLDOWN_SECONDS: number;
  VERIFICATION_MAX_ATTEMPTS: number;
  CLEANUP_INTERVAL_MINUTES: number;
  ACADEMIC_YEAR_ADVANCE_MONTH: number;
}

/**
 * Validates environment variables strictly without echoing raw secret values.
 */
export function parseEnv(rawEnv: NodeJS.ProcessEnv): AppEnv {
  const result = envSchema.safeParse(rawEnv);

  if (!result.success) {
    const issues = result.error.issues
      .map((issue) => `  - ${issue.path.join('.') || 'ENV'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }

  const data = result.data;

  // Enforce SSL guard for production and warn for Neon dev URLs without leaking credentials.
  const isNeonHost = (url: string): boolean => {
    try {
      return new URL(url).hostname.endsWith('.neon.tech');
    } catch {
      return false;
    }
  };
  const hasSslMode = (url: string): boolean => {
    try {
      const sslMode = new URL(url).searchParams.get('sslmode');
      return sslMode === 'require' || sslMode === 'verify-full' || sslMode === 'verify-ca';
    } catch {
      return false;
    }
  };

  if (data.NODE_ENV === 'production') {
    if (!hasSslMode(data.DATABASE_URL)) {
      throw new Error(
        'Invalid environment configuration:\n  - DATABASE_URL: sslmode=require is required in production',
      );
    }
    if (!hasSslMode(data.DIRECT_URL)) {
      throw new Error(
        'Invalid environment configuration:\n  - DIRECT_URL: sslmode=require is required in production',
      );
    }
    if (data.FRONTEND_URL && data.FRONTEND_URL.includes('localhost')) {
      console.warn('Warning: FRONTEND_URL points to localhost in production.');
    }
    if (data.CORS_ORIGINS.some((origin) => origin.includes('localhost'))) {
      console.warn('Warning: CORS_ORIGINS contains localhost in production.');
    }
  } else if (data.NODE_ENV === 'development') {
    if (
      (isNeonHost(data.DATABASE_URL) && !hasSslMode(data.DATABASE_URL)) ||
      (isNeonHost(data.DIRECT_URL) && !hasSslMode(data.DIRECT_URL))
    ) {
      console.warn(
        'Warning: Neon PostgreSQL connection string should include sslmode=require in .env.',
      );
    }
  }

  const hasGoogleId = Boolean(data.GOOGLE_CLIENT_ID);
  const hasGoogleSecret = Boolean(data.GOOGLE_CLIENT_SECRET);
  if (hasGoogleId !== hasGoogleSecret) {
    throw new Error(
      'Invalid environment configuration:\n  - GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must both be set or both omitted',
    );
  }

  const primaryOrigin = data.CORS_ORIGINS[0] ?? 'http://localhost:3000';
  const isProduction = data.NODE_ENV === 'production';

  return {
    ...data,
    isProduction,
    isDevelopment: data.NODE_ENV === 'development',
    isTest: data.NODE_ENV === 'test',
    FRONTEND_URL: data.FRONTEND_URL ?? primaryOrigin,
    ENABLE_API_DOCS: data.ENABLE_API_DOCS ?? !isProduction,
    PORTAL_VERIFICATION_MODE:
      data.PORTAL_VERIFICATION_MODE ?? (data.NODE_ENV === 'test' ? 'mock' : 'puppeteer'),
  };
}
