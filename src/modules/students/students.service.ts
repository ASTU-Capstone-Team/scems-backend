import type { Request } from 'express';
import { prisma } from '../../config/db.js';
import { env } from '../../config/env.js';
import { normalizeStudentId } from '../../integrations/portalVerification/portalMapper.js';
import {
  kickVerificationQueueWorker,
  portalCircuitBreaker,
} from '../../integrations/portalVerification/verificationQueue.service.js';
import { AppError } from '../../middleware/errorHandler.js';
import { recordAudit } from '../audit/audit.service.js';
import type { VerifyIdentityInput } from './students.validation.js';
import {
  assertCanSubmitVerification,
  computeCooldownRemainingSeconds,
} from './verificationPolicy.js';

/**
 * Step 2: Validates retry policy & BR-11 uniqueness, creates a QUEUED
 * StudentVerificationAttempt, kicks the async Puppeteer worker, and returns immediately (202).
 */
export async function submitStudentVerification(
  userId: string,
  input: VerifyIdentityInput,
  req: Request,
) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      role: true,
      linkedStudentId: true,
      verificationStatus: true,
      verificationDeadlineAt: true,
      verificationAttempts: true,
      lastVerificationAttemptAt: true,
    },
  });

  if (!user) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User account not found');
  }

  if (user.role !== 'STUDENT') {
    throw new AppError(403, 'FORBIDDEN', 'Only student accounts require identity verification');
  }

  const inFlight = await prisma.studentVerificationAttempt.findFirst({
    where: { userId: user.id, status: { in: ['QUEUED', 'IN_PROGRESS'] } },
    select: { id: true },
  });

  const now = new Date();
  assertCanSubmitVerification({
    verificationStatus: user.verificationStatus,
    linkedStudentId: user.linkedStudentId,
    verificationDeadlineAt: user.verificationDeadlineAt,
    verificationAttempts: user.verificationAttempts,
    lastVerificationAttemptAt: user.lastVerificationAttemptAt,
    cooldownSeconds: env.VERIFICATION_COOLDOWN_SECONDS,
    maxAttempts: env.VERIFICATION_MAX_ATTEMPTS,
    hasInFlightAttempt: Boolean(inFlight),
    now,
  });

  if (portalCircuitBreaker.isOpen()) {
    throw new AppError(
      503,
      'PORTAL_TEMPORARILY_UNAVAILABLE',
      'The ASTU student portal is temporarily unavailable. Please try again in a few minutes.',
    );
  }

  const normalizedId = normalizeStudentId(input.studentId);
  const cleanedName = input.fullName.trim().replace(/\s+/g, ' ');

  // Fast BR-11 pre-check: avoid launching Puppeteer if this Student ID is already linked elsewhere
  const existingStudent = await prisma.student.findFirst({
    where: { studentId: { equals: normalizedId, mode: 'insensitive' } },
    select: { id: true, userAccount: { select: { id: true } } },
  });
  if (existingStudent?.userAccount && existingStudent.userAccount.id !== user.id) {
    throw new AppError(
      409,
      'STUDENT_ID_ALREADY_LINKED',
      'This Student ID is already linked to another SCEMS account',
    );
  }

  const attempt = await prisma.$transaction(
    async (tx) => {
      const created = await tx.studentVerificationAttempt.create({
        data: {
          userId: user.id,
          submittedFullName: cleanedName,
          submittedStudentId: normalizedId,
          status: 'QUEUED',
        },
        select: {
          id: true,
          submittedFullName: true,
          submittedStudentId: true,
          status: true,
          step1Matched: true,
          step2Matched: true,
          createdAt: true,
        },
      });

      await tx.user.update({
        where: { id: user.id },
        data: {
          verificationStatus: 'VERIFYING',
          verificationAttempts: { increment: 1 },
          lastVerificationAttemptAt: now,
          lastVerificationErrorCode: null,
          lastVerificationError: null,
        },
      });

      await recordAudit(tx, {
        actorId: user.id,
        actorRole: 'STUDENT',
        action: 'STUDENT_VERIFICATION_SUBMITTED',
        entityType: 'USER',
        entityId: user.id,
        newValue: {
          attemptId: created.id,
          submittedStudentId: normalizedId,
        },
        req,
      });

      return created;
    },
    { maxWait: 10_000, timeout: 20_000 },
  );

  // Process asynchronously so HTTP returns quickly (202 Accepted)
  kickVerificationQueueWorker();

  return {
    attemptId: attempt.id,
    status: attempt.status,
    submittedFullName: attempt.submittedFullName,
    submittedStudentId: attempt.submittedStudentId,
    verificationStatus: 'VERIFYING' as const,
    attemptsRemaining: Math.max(0, env.VERIFICATION_MAX_ATTEMPTS - (user.verificationAttempts + 1)),
    verificationDeadlineAt: user.verificationDeadlineAt,
  };
}

export async function getStudentVerificationStatus(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      role: true,
      linkedStudentId: true,
      verificationStatus: true,
      verificationDeadlineAt: true,
      verifiedAt: true,
      verificationAttempts: true,
      lastVerificationAttemptAt: true,
      lastVerificationErrorCode: true,
      lastVerificationError: true,
      linkedStudent: {
        select: {
          id: true,
          studentId: true,
          fullName: true,
          academicStatus: true,
          portalStatusRaw: true,
          portalDepartmentRaw: true,
          portalBatchRaw: true,
          hasJoinedDepartment: true,
          category: true,
          yearLevel: true,
          school: { select: { id: true, code: true, name: true } },
          department: { select: { id: true, code: true, name: true } },
        },
      },
    },
  });

  if (!user) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User account not found');
  }

  const latestAttempt = await prisma.studentVerificationAttempt.findFirst({
    where: { userId: user.id },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      submittedFullName: true,
      submittedStudentId: true,
      status: true,
      step1Matched: true,
      step2Matched: true,
      errorCode: true,
      errorMessage: true,
      startedAt: true,
      completedAt: true,
      createdAt: true,
    },
  });

  const now = new Date();
  const isExpired =
    user.verificationStatus !== 'VERIFIED' &&
    (user.verificationStatus === 'EXPIRED' ||
      (user.verificationDeadlineAt !== null && user.verificationDeadlineAt <= now));

  return {
    verificationStatus: isExpired ? 'EXPIRED' : user.verificationStatus,
    verificationDeadlineAt: user.verificationDeadlineAt,
    verifiedAt: user.verifiedAt,
    verificationAttempts: user.verificationAttempts,
    attemptsRemaining: Math.max(0, env.VERIFICATION_MAX_ATTEMPTS - user.verificationAttempts),
    cooldownRemainingSeconds: computeCooldownRemainingSeconds(
      user.lastVerificationAttemptAt,
      env.VERIFICATION_COOLDOWN_SECONDS,
      now,
    ),
    lastVerificationErrorCode: user.lastVerificationErrorCode,
    lastVerificationError: user.lastVerificationError,
    linkedStudent: user.linkedStudent,
    latestAttempt,
  };
}
