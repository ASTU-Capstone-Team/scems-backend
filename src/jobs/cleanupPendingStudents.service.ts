import type { Prisma } from '@prisma/client';
import { DEFAULT_TX_OPTIONS, prisma } from '../config/db.js';

const CLEANUP_ADVISORY_LOCK_ID = 72002026; // Stable integer lock key for multi-instance safety

/**
 * Safety filter matching ONLY unlinked pending STUDENT accounts past their 72h deadline.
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
 * Uses a transaction-scoped advisory lock (`pg_try_advisory_xact_lock`) so it is safe
 * behind Neon PgBouncer transaction pooling, and batches writes for low latency.
 * Preserves append-only audit_logs intact (actorId is stored as a snapshot without a FK).
 */
export async function cleanupExpiredPendingStudents(
  now: Date = new Date(),
  batchSize = 100,
): Promise<CleanupResult> {
  return prisma.$transaction(async (tx) => {
    const lockRows = await tx.$queryRaw<Array<{ locked: boolean }>>`
      SELECT pg_try_advisory_xact_lock(${CLEANUP_ADVISORY_LOCK_ID}) AS locked
    `;
    if (!lockRows[0]?.locked) {
      return { purgedCount: 0, skippedDueToLock: true };
    }

    const expiredUsers = await tx.user.findMany({
      where: buildExpiredPendingStudentWhere(now),
      select: {
        id: true,
        email: true,
        verificationDeadlineAt: true,
      },
      orderBy: { verificationDeadlineAt: 'asc' },
      take: batchSize,
    });

    if (expiredUsers.length === 0) {
      return { purgedCount: 0, skippedDueToLock: false };
    }

    const userIds = expiredUsers.map((u) => u.id);
    const emails = expiredUsers.map((u) => u.email);

    // Delete any pending Better Auth verification/reset tokens for these emails
    await tx.verification.deleteMany({
      where: {
        OR: emails.map((email) => ({
          identifier: { equals: email, mode: 'insensitive' as const },
        })),
      },
    });

    // Remove unsent queued notifications targeting these deleted pending users
    await tx.notification.deleteMany({
      where: { recipientUserId: { in: userIds }, status: 'QUEUED' },
    });

    // Record non-PII immutable audit events prior to deleting user rows
    await tx.auditLog.createMany({
      data: expiredUsers.map((user) => ({
        actorId: null,
        actorRole: null,
        action: 'PENDING_STUDENT_PURGED',
        entityType: 'USER',
        entityId: user.id,
        oldValueJson: {
          reason: 'VERIFICATION_DEADLINE_EXCEEDED',
          deadlineAt: user.verificationDeadlineAt?.toISOString() ?? null,
        },
      })),
    });

    // Cascades sessions, accounts (password/OAuth), and student_verification_attempts
    const deleted = await tx.user.deleteMany({
      where: { id: { in: userIds } },
    });

    return { purgedCount: deleted.count, skippedDueToLock: false };
  }, DEFAULT_TX_OPTIONS);
}
