import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { openAPI } from 'better-auth/plugins/open-api';
import { prisma } from './db.js';

const secret = process.env.BETTER_AUTH_SECRET;
if (!secret || secret.length < 32) {
  throw new Error('BETTER_AUTH_SECRET must be set and at least 32 characters long.');
}

const baseURL = process.env.BETTER_AUTH_URL ?? 'http://localhost:5000';
const trustedOrigins = (process.env.CORS_ORIGINS ?? 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

const isProduction = process.env.NODE_ENV === 'production';

export const auth = betterAuth({
  database: prismaAdapter(prisma, {
    provider: 'postgresql',
  }),
  secret,
  baseURL,
  trustedOrigins,

  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    maxPasswordLength: 128,
    autoSignIn: true,
  },

  // Database-backed sessions in HttpOnly cookies (Better Auth's recommended model):
  // - Sliding renewal via expiresIn + updateAge
  // - Short-lived signed cookieCache avoids a DB query on every request, while still
  //   re-checking PostgreSQL every 5 minutes so revocations/role changes take effect quickly.
  session: {
    expiresIn: 60 * 60 * 24 * 7, // 7 days
    updateAge: 60 * 60 * 24, // refresh session expiry once per day on active use
    freshAge: 60 * 15, // require recent login (15 min) for sensitive actions
    cookieCache: {
      enabled: true,
      maxAge: 60 * 5, // 5-minute signed cache (acts like a short-lived access token)
      strategy: 'compact',
      refreshCache: false, // keep false so DB revocation & RBAC changes stay authoritative
    },
  },

  // Built-in auth rate limiting (protects sign-in/sign-up from brute-force attempts)
  rateLimit: {
    enabled: true,
    window: 60, // seconds
    max: 60,
    customRules: {
      '/sign-in/email': {
        window: 60,
        max: 5,
      },
    },
  },

  // Custom SCEMS fields on User. `input: false` ensures clients cannot self-assign roles.
  user: {
    additionalFields: {
      role: {
        type: 'string',
        required: false,
        defaultValue: 'ROLE_STUDENT',
        input: false,
      },
      unitId: {
        type: 'string',
        required: false,
        input: false,
      },
      isActive: {
        type: 'boolean',
        required: false,
        defaultValue: true,
        input: false,
      },
    },
  },

  advanced: {
    useSecureCookies: isProduction,
    defaultCookieAttributes: {
      httpOnly: true,
      sameSite: 'lax', // Use 'none' (+ secure: true) only if frontend & API live on different root domains
      secure: isProduction,
    },
  },

  // Exposes Better Auth's interactive docs at /api/auth/reference
  plugins: [openAPI()],
});

export type AuthSession = typeof auth.$Infer.Session;
