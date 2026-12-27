import type { Prisma } from '@prisma/client';
import { prisma } from '../config/db.js';
import { recordAudit } from '../modules/audit/audit.service.js';

const CLEANUP_ADVISORY_LOCK_ID = 72002026; // Stable integer lock key for multi-instance safety

/**
 * Safety filter matching ONLY unverified pending STUDENT accounts past their 72h deadline.
 * Never matches staff accounts or verified/linked students.
 */
export function buildExpiredPendingStudentWhere(now: Date = new Date()): Prisma.UserWhereInput {
  return {
    role: 'STUDENT',
    linkedStudentId: null,
    verificationStatus: {
      in: ['PENDING_VERIFICATION', 'FAILED', 'EXPIRED'],
    },
    verificationDeadlineAt: {
      lte: now,
    },
  };
}

export interface CleanupResult {
  purgedCount: number;
  skippedDueToLock: boolean;
}

/**
 * Deletes expired pending student accounts and their associated auth/verification data.
 * Preserves append-only audit_logs (actorId becomes NULL via ON DELETE SET NULL).
 */
export async function cleanupExpiredPendingStudents(
  now: Date = new Date(),
  batchSize = 100,
): Promise<CleanupResult> {
  // Acquire PostgreSQL transaction-scoped advisory lock so multiple server instances don't double-run.
  const lockRows = await prisma.$queryRaw<Array<{ locked: boolean }>>`
    SELECT pg_try_advisory_lock(${CLEANUP_ADVISORY_LOCK_ID}) AS locked
  `;
  if (!lockRows[0]?.locked) {
    return { purgedCount: 0, skippedDueToLock: true };
  }

  let purgedCount = 0;

  try {
    const expiredUsers = await prisma.user.findMany({
      where: buildExpiredPendingStudentWhere(now),
      select: {
        id: true,
        email: true,
        verificationDeadlineAt: true,
      },
      orderBy: { verificationDeadlineAt: 'asc' },
      take: batchSize,
    });

    for (const user of expiredUsers) {
      await prisma.$transaction(async (tx) => {
        // Delete any pending Better Auth verification/reset tokens for this email
        await tx.verification.deleteMany({
          where: { identifier: { equals: user.email, mode: 'insensitive' } },
        });

        // Remove unsent queued notifications targeting this deleted pending user
        await tx.notification.deleteMany({
          where: { recipientUserId: user.id, status: 'QUEUED' },
        });

        // Record non-PII immutable audit event prior to deleting the user row
        await recordAudit(tx, {
          actorId: null,
          actorRole: null,
          action: 'PENDING_STUDENT_PURGED',
          entityType: 'USER',
          entityId: user.id,
          oldValue: {
            reason: 'VERIFICATION_DEADLINE_EXCEEDED',
            deadlineAt: user.verificationDeadlineAt?.toISOString() ?? null,
          },
        });

        // Cascades sessions, accounts (password/OAuth), and student_verification_attempts
        await tx.user.delete({
          where: { id: user.id },
        });
      });

      purgedCount += 1;
    }

    return { purgedCount, skippedDueToLock: false };
  } finally {
    await prisma.$queryRaw`
      SELECT pg_advisory_unlock(${CLEANUP_ADVISORY_LOCK_ID})
    `.catch(() => undefined);
  }
}
