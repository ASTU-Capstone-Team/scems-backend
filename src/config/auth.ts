import { betterAuth } from 'better-auth';
import { prismaAdapter } from 'better-auth/adapters/prisma';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { openAPI } from 'better-auth/plugins/open-api';
import { prisma } from './db.js';
import { env } from './env.js';
import { enqueueNotification } from '../integrations/notifications/outbox.service.js';
import {
  checkAccountLockout,
  recordFailedLoginAttempt,
  resetFailedLoginAttempts,
} from '../modules/auth/lockout.service.js';

const hasGoogleOAuth = Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);

export const auth = betterAuth({
  database: prismaAdapter(prisma, {
    provider: 'postgresql',
  }),
  secret: env.BETTER_AUTH_SECRET,
  baseURL: env.BETTER_AUTH_URL,
  trustedOrigins: env.CORS_ORIGINS,

  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    maxPasswordLength: 128,
    autoSignIn: true,
    // 1-hour single-use password reset token (FR-AUTH-04)
    resetPasswordTokenExpiresIn: 60 * 60,
    sendResetPassword: async ({ user, url }) => {
      await enqueueNotification(prisma, {
        recipientUserId: user.id,
        recipientEmail: user.email,
        eventType: 'PASSWORD_RESET',
        subject: 'ASTU SCEMS — Reset Your Password',
        payload: {
          message: `You requested a password reset for your ASTU SCEMS account. Use this link within 1 hour: ${url}`,
          resetUrl: url,
        },
      });
    },
  },

  // Google OAuth enabled whenever credentials are configured (FR-AUTH-02).
  // First-time Google sign-ins stay unlinked until POST /api/v1/students/verify-identity (BR-11).
  ...(hasGoogleOAuth
    ? {
        socialProviders: {
          google: {
            clientId: env.GOOGLE_CLIENT_ID!,
            clientSecret: env.GOOGLE_CLIENT_SECRET!,
          },
        },
      }
    : {}),

  // Database-backed sessions in HttpOnly cookies:
  // - Sliding renewal via expiresIn + updateAge
  // - Short-lived signed cookieCache avoids a DB query on every request while
  //   re-checking PostgreSQL every 5 minutes so revocations/role changes take effect promptly.
  session: {
    expiresIn: 60 * 60 * 24 * 7, // 7 days
    updateAge: 60 * 60 * 24, // refresh session expiry once per day on active use
    freshAge: 60 * 15, // require recent login (15 min) for sensitive actions
    cookieCache: {
      enabled: true,
      maxAge: 60 * 5,
      strategy: 'compact',
      refreshCache: false,
    },
  },

  // Built-in route rate limiting (defense in depth alongside per-account lockout)
  rateLimit: {
    enabled: true,
    window: 60,
    max: 60,
    customRules: {
      '/sign-in/email': {
        window: 60,
        max: 10,
      },
      '/request-password-reset': {
        window: 60,
        max: 5,
      },
    },
  },

  // Per-account 5-attempt lockout with 15-minute cooldown (FR-AUTH-05)
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.path !== '/sign-in/email') return;

      const body = ctx.body as { email?: unknown } | undefined;
      if (typeof body?.email !== 'string') return;

      const status = await checkAccountLockout(body.email);
      if (status.locked) {
        const minutes = Math.ceil(status.retryAfterSeconds / 60);
        throw new APIError('TOO_MANY_REQUESTS', {
          message: `Account temporarily locked after repeated failed sign-in attempts. Try again in ${minutes} minute(s).`,
        });
      }
    }),
    after: createAuthMiddleware(async (ctx) => {
      if (ctx.path !== '/sign-in/email') return;

      const newSession = ctx.context.newSession;
      if (newSession?.user?.id) {
        await resetFailedLoginAttempts(newSession.user.id);
        return;
      }

      const body = ctx.body as { email?: unknown } | undefined;
      if (typeof body?.email !== 'string') return;

      const ipHeader = ctx.headers?.get('x-forwarded-for');
      const ipAddress = ipHeader?.split(',')[0]?.trim() ?? null;
      await recordFailedLoginAttempt(body.email, ipAddress);
    }),
  },

  // Custom SCEMS fields on User. `input: false` ensures clients cannot self-assign roles or scopes.
  user: {
    additionalFields: {
      role: {
        type: 'string',
        required: false,
        defaultValue: 'STUDENT',
        input: false,
      },
      isActive: {
        type: 'boolean',
        required: false,
        defaultValue: true,
        input: false,
      },
      phone: {
        type: 'string',
        required: false,
        input: true,
      },
      officeLocation: {
        type: 'string',
        required: false,
        input: true,
      },
      linkedStudentId: {
        type: 'string',
        required: false,
        input: false,
      },
      serviceUnitId: {
        type: 'string',
        required: false,
        input: false,
      },
      deptId: {
        type: 'string',
        required: false,
        input: false,
      },
      schoolId: {
        type: 'string',
        required: false,
        input: false,
      },
      entityId: {
        type: 'string',
        required: false,
        input: false,
      },
    },
  },

  advanced: {
    useSecureCookies: env.isProduction,
    defaultCookieAttributes: {
      httpOnly: true,
      sameSite: 'lax', // Use 'none' (+ secure: true) only if frontend & API live on different root domains
      secure: env.isProduction,
    },
  },

  // Exposes Better Auth's interactive docs at /api/auth/reference
  plugins: [openAPI()],
});

export type AuthSession = typeof auth.$Infer.Session;
