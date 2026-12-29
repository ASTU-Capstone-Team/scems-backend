import { DEFAULT_TX_OPTIONS, prisma } from '../../config/db.js';
import { recordAudit } from '../audit/audit.service.js';

export const MAX_FAILED_LOGIN_ATTEMPTS = 5;
export const LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes (FR-AUTH-05)

export interface LockoutCheckResult {
  locked: boolean;
  lockedUntil: Date | null;
  retryAfterSeconds: number;
}

export function computeNextLockoutState(
  currentAttempts: number,
  now: Date = new Date(),
): { failedLoginAttempts: number; lockedUntil: Date | null; justLocked: boolean } {
  const nextAttempts = currentAttempts + 1;
  if (nextAttempts >= MAX_FAILED_LOGIN_ATTEMPTS) {
    return {
      failedLoginAttempts: nextAttempts,
      lockedUntil: new Date(now.getTime() + LOCKOUT_DURATION_MS),
      justLocked: true,
    };
  }

  return {
    failedLoginAttempts: nextAttempts,
    lockedUntil: null,
    justLocked: false,
  };
}

export async function checkAccountLockout(
  email: string,
  now: Date = new Date(),
): Promise<LockoutCheckResult> {
  const normalizedEmail = email.trim().toLowerCase();
  const user = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    select: { lockedUntil: true },
  });

  if (!user?.lockedUntil || user.lockedUntil <= now) {
    return { locked: false, lockedUntil: null, retryAfterSeconds: 0 };
  }

  const retryAfterSeconds = Math.max(
    1,
    Math.ceil((user.lockedUntil.getTime() - now.getTime()) / 1000),
  );
  return {
    locked: true,
    lockedUntil: user.lockedUntil,
    retryAfterSeconds,
  };
}

export async function recordFailedLoginAttempt(
  email: string,
  ipAddress?: string | null,
): Promise<void> {
  const normalizedEmail = email.trim().toLowerCase();
  const user = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    select: { id: true, role: true, failedLoginAttempts: true, lockedUntil: true },
  });

  if (!user) return;

  const now = new Date();
  // If a previous lockout has expired, start counting fresh from 0.
  const baseAttempts = user.lockedUntil && user.lockedUntil <= now ? 0 : user.failedLoginAttempts;
  const next = computeNextLockoutState(baseAttempts, now);

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: next.failedLoginAttempts,
        lockedUntil: next.lockedUntil,
      },
    });

    if (next.justLocked) {
      await recordAudit(tx, {
        actorId: user.id,
        actorRole: user.role,
        action: 'AUTH_ACCOUNT_LOCKED',
        entityType: 'USER',
        entityId: user.id,
        newValue: {
          failedLoginAttempts: next.failedLoginAttempts,
          lockedUntil: next.lockedUntil?.toISOString() ?? null,
        },
        ipAddress: ipAddress ?? null,
      });
    }
  }, DEFAULT_TX_OPTIONS);
}

export async function resetFailedLoginAttempts(userId: string): Promise<void> {
  await prisma.user.updateMany({
    where: {
      id: userId,
      OR: [{ failedLoginAttempts: { gt: 0 } }, { lockedUntil: { not: null } }],
    },
    data: {
      failedLoginAttempts: 0,
      lockedUntil: null,
    },
  });
}
