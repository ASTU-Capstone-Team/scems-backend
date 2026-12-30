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
  // First-time Google sign-ins start as PENDING_VERIFICATION with a 72h deadline.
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

  // Link trusted Google logins to existing accounts with the same email (preventing duplicate
  // users), including MVP email/password student accounts where email verification is disabled.
  // NOTE (Security & Upgrade): `requireLocalEmailVerified: false` is required here while email
  // verification is skipped in MVP, and is deprecated in Better Auth 1.7.x (planned unconditional
  // gate in a future minor). Enable email verification before production to eliminate
  // pre-account takeover risk.
  account: {
    accountLinking: {
      enabled: true,
      trustedProviders: ['google'],
      requireLocalEmailVerified: false,
    },
  },

  // Redirect OAuth errors back to the frontend login page instead of raw backend error pages.
  onAPIError: {
    errorURL: `${env.FRONTEND_URL.replace(/\/$/, '')}/login`,
  },

  // Database-backed sessions in HttpOnly cookies
  session: {
    expiresIn: 60 * 60 * 24 * 7, // 7 days
    updateAge: 60 * 60 * 24,
    freshAge: 60 * 15,
    // Disabled so role/scope updates, account deactivation, and async student portal
    // verification take effect immediately on every request (prevents stale 403 loops).
    cookieCache: {
      enabled: false,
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

  // Ensure every self-registered or OAuth student starts with PENDING_VERIFICATION and a 72h deadline
  databaseHooks: {
    user: {
      create: {
        before: async (user) => {
          const role = (user as { role?: string }).role ?? 'STUDENT';
          const linkedStudentId = (user as { linkedStudentId?: string | null }).linkedStudentId;
          if (role === 'STUDENT' && !linkedStudentId) {
            return {
              data: {
                ...user,
                verificationStatus: 'PENDING_VERIFICATION',
                verificationDeadlineAt: new Date(
                  Date.now() + env.VERIFICATION_DEADLINE_HOURS * 60 * 60 * 1000,
                ),
              },
            };
          }
          return { data: user };
        },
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
      verificationStatus: {
        type: 'string',
        required: false,
        defaultValue: 'PENDING_VERIFICATION',
        input: false,
      },
      verificationDeadlineAt: {
        type: 'date',
        required: false,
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
      collegeId: {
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
      sameSite: env.COOKIE_SAME_SITE,
      secure: env.isProduction,
    },
  },

  plugins: [openAPI()],
});

export type AuthSession = typeof auth.$Infer.Session;
