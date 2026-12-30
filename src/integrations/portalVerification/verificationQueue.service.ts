import type { Prisma } from '@prisma/client';
import { DEFAULT_TX_OPTIONS, prisma } from '../../config/db.js';
import { env } from '../../config/env.js';
import { enqueueNotification } from '../notifications/outbox.service.js';
import { recordAudit } from '../../modules/audit/audit.service.js';
import { isPrismaUniqueError } from '../../utils/prismaErrors.js';
import { portalVerificationService } from './index.js';
import {
  computeYearLevel,
  inferEnrollmentFromStudentId,
  mapPortalStatusToAcademicStatus,
  matchAcademicUnitFromPortal,
  normalizeStudentId,
  parseAdmissionYearStart,
  parsePortalRegistrationStatus,
  parseYearLevelFromBatch,
} from './portalMapper.js';
import type {
  PortalVerificationResult,
  StudentPortalVerificationService,
} from './portalVerification.interface.js';

const CIRCUIT_BREAKER_THRESHOLD = 5;
const CIRCUIT_BREAKER_COOLDOWN_MS = 5 * 60 * 1000;
const MAX_TRANSIENT_RETRIES = 1;
const STALE_ATTEMPT_TIMEOUT_MS = 5 * 60 * 1000;
const VERIFICATION_TX_OPTIONS = { ...DEFAULT_TX_OPTIONS, timeout: 30_000 };

/**
 * Recovers verification jobs left IN_PROGRESS after a crash/redeploy and wakes the worker
 * if any QUEUED attempts are waiting.
 */
export async function recoverStuckVerificationAttempts(
  now: Date = new Date(),
): Promise<{ resetCount: number; queuedCount: number }> {
  const staleBefore = new Date(now.getTime() - STALE_ATTEMPT_TIMEOUT_MS);
  const reset = await prisma.studentVerificationAttempt.updateMany({
    where: {
      status: 'IN_PROGRESS',
      OR: [{ startedAt: { lt: staleBefore } }, { startedAt: null }],
    },
    data: {
      status: 'QUEUED',
      startedAt: null,
    },
  });

  const queuedCount = await prisma.studentVerificationAttempt.count({
    where: { status: 'QUEUED' },
  });

  if (queuedCount > 0) {
    kickVerificationQueueWorker();
  }

  return { resetCount: reset.count, queuedCount };
}

export class PortalCircuitBreaker {
  private consecutiveFailures = 0;
  private openUntilMs = 0;

  isOpen(nowMs: number = Date.now()): boolean {
    if (this.openUntilMs > nowMs) return true;
    if (this.openUntilMs > 0 && this.openUntilMs <= nowMs) {
      this.openUntilMs = 0;
      this.consecutiveFailures = 0;
    }
    return false;
  }

  recordSuccess(): void {
    this.consecutiveFailures = 0;
    this.openUntilMs = 0;
  }

  recordFailure(shouldTrip: boolean, nowMs: number = Date.now()): void {
    if (!shouldTrip) return;
    this.consecutiveFailures += 1;
    if (this.consecutiveFailures >= CIRCUIT_BREAKER_THRESHOLD) {
      this.openUntilMs = nowMs + CIRCUIT_BREAKER_COOLDOWN_MS;
    }
  }
}

export const portalCircuitBreaker = new PortalCircuitBreaker();

let activeWorkerPromise: Promise<void> | null = null;
let rerunRequested = false;

/**
 * Triggers asynchronous processing of QUEUED verification attempts in the background.
 * Safe to call repeatedly — coalesces concurrent wakes into one draining loop.
 */
export function kickVerificationQueueWorker(): void {
  if (activeWorkerPromise) {
    rerunRequested = true;
    return;
  }

  activeWorkerPromise = (async () => {
    do {
      rerunRequested = false;
      await drainVerificationQueue();
    } while (rerunRequested);
  })()
    .catch((err) => {
      console.error('Verification queue worker error:', err);
    })
    .finally(() => {
      activeWorkerPromise = null;
    });
}

export async function drainVerificationQueue(
  options: {
    batchSize?: number;
    service?: StudentPortalVerificationService;
    breaker?: PortalCircuitBreaker;
  } = {},
): Promise<{ processed: number }> {
  const batchSize = options.batchSize ?? 5;
  const service = options.service ?? portalVerificationService;
  const breaker = options.breaker ?? portalCircuitBreaker;
  let processed = 0;

  for (let i = 0; i < batchSize; i += 1) {
    if (breaker.isOpen()) break;

    const queued = await prisma.studentVerificationAttempt.findFirst({
      where: { status: 'QUEUED' },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });

    if (!queued) break;

    // Atomically claim the job so concurrent workers cannot process the same attempt twice
    const claim = await prisma.studentVerificationAttempt.updateMany({
      where: { id: queued.id, status: 'QUEUED' },
      data: {
        status: 'IN_PROGRESS',
        startedAt: new Date(),
        attempts: { increment: 1 },
      },
    });
    if (claim.count !== 1) continue;

    await processSingleVerificationAttempt(queued.id, service, breaker);
    processed += 1;
  }

  return { processed };
}

export async function processSingleVerificationAttempt(
  attemptId: string,
  service: StudentPortalVerificationService = portalVerificationService,
  breaker: PortalCircuitBreaker = portalCircuitBreaker,
): Promise<void> {
  const attempt = await prisma.studentVerificationAttempt.findUnique({
    where: { id: attemptId },
    include: {
      user: {
        select: {
          id: true,
          email: true,
          role: true,
          linkedStudentId: true,
          verificationDeadlineAt: true,
        },
      },
    },
  });

  if (!attempt) return;

  if (attempt.user.linkedStudentId) {
    await prisma.studentVerificationAttempt.update({
      where: { id: attempt.id },
      data: {
        status: 'FAILED',
        errorCode: 'IDENTITY_ALREADY_LINKED',
        errorMessage: 'This account is already verified and linked to a Student ID.',
        completedAt: new Date(),
      },
    });
    return;
  }

  let result: PortalVerificationResult = await service.verifyStudent({
    submittedFullName: attempt.submittedFullName,
    submittedStudentId: attempt.submittedStudentId,
  });

  // Single internal retry on transient portal failure (timeout / 5xx)
  if (!result.ok && result.retryable && attempt.attempts <= MAX_TRANSIENT_RETRIES) {
    await prisma.studentVerificationAttempt.update({
      where: { id: attempt.id },
      data: { attempts: { increment: 1 } },
    });
    result = await service.verifyStudent({
      submittedFullName: attempt.submittedFullName,
      submittedStudentId: attempt.submittedStudentId,
    });
  }

  const now = new Date();

  if (!result.ok) {
    breaker.recordFailure(result.tripCircuitBreaker);

    await prisma.$transaction(async (tx) => {
      await tx.studentVerificationAttempt.update({
        where: { id: attempt.id },
        data: {
          status: 'FAILED',
          step1Matched: result.step1Matched,
          step2Matched: result.step2Matched,
          errorCode: result.errorCode,
          errorMessage: result.errorMessage,
          ...(result.rawDebug
            ? { portalResponseJson: result.rawDebug as Prisma.InputJsonValue }
            : {}),
          completedAt: now,
        },
      });

      const isExpired =
        attempt.user.verificationDeadlineAt !== null && attempt.user.verificationDeadlineAt <= now;

      await tx.user.update({
        where: { id: attempt.user.id },
        data: {
          verificationStatus: isExpired ? 'EXPIRED' : 'FAILED',
          lastVerificationErrorCode: result.errorCode,
          lastVerificationError: result.errorMessage,
        },
      });

      await recordAudit(tx, {
        actorId: attempt.user.id,
        actorRole: attempt.user.role,
        action: 'STUDENT_VERIFICATION_FAILED',
        entityType: 'USER',
        entityId: attempt.user.id,
        newValue: {
          attemptId: attempt.id,
          errorCode: result.errorCode,
          step1Matched: result.step1Matched,
          step2Matched: result.step2Matched,
        },
      });
    }, VERIFICATION_TX_OPTIONS);
    return;
  }

  breaker.recordSuccess();
  const portalStudent = result.student;
  const normalizedOfficialId = normalizeStudentId(portalStudent.officialStudentId);
  const [colleges, departments] = await Promise.all([
    prisma.college.findMany({
      where: { isActive: true },
      select: {
        id: true,
        code: true,
        name: true,
        aliases: true,
        programDurationYears: true,
        isDivision: true,
      },
    }),
    prisma.department.findMany({
      where: { isActive: true },
      select: {
        id: true,
        code: true,
        name: true,
        aliases: true,
        collegeId: true,
        programDurationYears: true,
      },
    }),
  ]);
  const mappedUnit = matchAcademicUnitFromPortal(
    portalStudent.departmentRaw,
    colleges,
    departments,
  );
  const mappedRegistrationStatus = parsePortalRegistrationStatus(portalStudent.statusRaw);
  const mappedAcademicStatus = mapPortalStatusToAcademicStatus(portalStudent.statusRaw);
  const mappedAdmissionYearStart = parseAdmissionYearStart(portalStudent.batchRaw);
  const enrollmentFromId = inferEnrollmentFromStudentId(normalizedOfficialId);
  const computedYear = computeYearLevel({
    admissionYearStart: mappedAdmissionYearStart,
    programDurationYears: mappedUnit.programDurationYears,
    registrationStatus: mappedRegistrationStatus,
    now,
    advanceMonth: env.ACADEMIC_YEAR_ADVANCE_MONTH,
  });
  const mappedYearLevel = computedYear.yearLevel ?? parseYearLevelFromBatch(portalStudent.batchRaw);

  try {
    await prisma.$transaction(async (tx) => {
      // Upsert official campus student record (preserves existing CSV/admin overrides if already present)
      const existingStudent = await tx.student.findFirst({
        where: { studentId: { equals: normalizedOfficialId, mode: 'insensitive' } },
      });

      const student = existingStudent
        ? await tx.student.update({
            where: { id: existingStudent.id },
            data: {
              fullName: portalStudent.officialFullName,
              academicStatus: mappedAcademicStatus,
              registrationStatus: mappedRegistrationStatus,
              admissionYearStart: existingStudent.admissionYearStart ?? mappedAdmissionYearStart,
              deptId: existingStudent.deptId ?? mappedUnit.deptId,
              collegeId: existingStudent.collegeId ?? mappedUnit.collegeId,
              hasJoinedDepartment:
                existingStudent.hasJoinedDepartment || mappedUnit.hasJoinedDepartment,
              category: existingStudent.category ?? enrollmentFromId.category,
              isDormResident:
                existingStudent.verificationSource === 'PORTAL_SCRAPER'
                  ? enrollmentFromId.isDormResident
                  : existingStudent.isDormResident,
              yearLevel: existingStudent.yearLevel ?? mappedYearLevel,
              portalFirstName: portalStudent.firstName,
              portalFatherName: portalStudent.fatherName,
              portalGrandName: portalStudent.grandfatherName,
              portalDepartmentRaw: portalStudent.departmentRaw || null,
              portalBatchRaw: portalStudent.batchRaw || null,
              portalStatusRaw: portalStudent.statusRaw || null,
              photoUrl: portalStudent.photoUrl,
              portalVerifiedAt: now,
              verificationSource:
                existingStudent.verificationSource === 'CSV_IMPORT'
                  ? 'CSV_IMPORT'
                  : 'PORTAL_SCRAPER',
            },
          })
        : await tx.student.create({
            data: {
              studentId: normalizedOfficialId,
              fullName: portalStudent.officialFullName,
              academicStatus: mappedAcademicStatus,
              registrationStatus: mappedRegistrationStatus,
              admissionYearStart: mappedAdmissionYearStart,
              deptId: mappedUnit.deptId,
              collegeId: mappedUnit.collegeId,
              hasJoinedDepartment: mappedUnit.hasJoinedDepartment,
              category: enrollmentFromId.category,
              isDormResident: enrollmentFromId.isDormResident,
              yearLevel: mappedYearLevel,
              portalFirstName: portalStudent.firstName,
              portalFatherName: portalStudent.fatherName,
              portalGrandName: portalStudent.grandfatherName,
              portalDepartmentRaw: portalStudent.departmentRaw || null,
              portalBatchRaw: portalStudent.batchRaw || null,
              portalStatusRaw: portalStudent.statusRaw || null,
              photoUrl: portalStudent.photoUrl,
              portalVerifiedAt: now,
              verificationSource: 'PORTAL_SCRAPER',
            },
          });

      // BR-11: Check that no other user already claimed this student record
      const existingLink = await tx.user.findFirst({
        where: { linkedStudentId: student.id, id: { not: attempt.user.id } },
        select: { id: true },
      });
      if (existingLink) {
        await tx.studentVerificationAttempt.update({
          where: { id: attempt.id },
          data: {
            status: 'FAILED',
            step1Matched: true,
            step2Matched: true,
            errorCode: 'STUDENT_ID_ALREADY_LINKED',
            errorMessage: 'This Student ID is already linked to another SCEMS account.',
            completedAt: now,
          },
        });
        await tx.user.update({
          where: { id: attempt.user.id },
          data: {
            verificationStatus: 'FAILED',
            lastVerificationErrorCode: 'STUDENT_ID_ALREADY_LINKED',
            lastVerificationError: 'This Student ID is already linked to another SCEMS account.',
          },
        });
        return;
      }

      await tx.user.update({
        where: { id: attempt.user.id },
        data: {
          name: portalStudent.officialFullName,
          linkedStudentId: student.id,
          verificationStatus: 'VERIFIED',
          verificationDeadlineAt: null,
          verifiedAt: now,
          lastVerificationErrorCode: null,
          lastVerificationError: null,
        },
      });

      await tx.studentVerificationAttempt.update({
        where: { id: attempt.id },
        data: {
          status: 'SUCCEEDED',
          step1Matched: true,
          step2Matched: true,
          portalResponseJson: {
            officialFullName: portalStudent.officialFullName,
            officialStudentId: normalizedOfficialId,
            departmentRaw: portalStudent.departmentRaw,
            batchRaw: portalStudent.batchRaw,
            statusRaw: portalStudent.statusRaw,
          },
          errorCode: null,
          errorMessage: null,
          completedAt: now,
        },
      });

      await enqueueNotification(tx, {
        recipientUserId: attempt.user.id,
        recipientEmail: attempt.user.email,
        eventType: 'STUDENT_VERIFIED',
        subject: 'ASTU SCEMS — Account Verified & Activated',
        payload: {
          message: `Welcome ${portalStudent.officialFullName}! Your ASTU Student ID (${normalizedOfficialId}) has been verified and your SCEMS account is now active.`,
          studentId: normalizedOfficialId,
        },
      });

      await recordAudit(tx, {
        actorId: attempt.user.id,
        actorRole: 'STUDENT',
        action: 'STUDENT_PORTAL_VERIFIED',
        entityType: 'USER',
        entityId: attempt.user.id,
        newValue: {
          linkedStudentId: student.id,
          studentId: normalizedOfficialId,
          portalStatusRaw: portalStudent.statusRaw,
          portalDepartmentRaw: portalStudent.departmentRaw,
        },
      });
    }, VERIFICATION_TX_OPTIONS);
  } catch (err) {
    if (isPrismaUniqueError(err)) {
      await prisma.studentVerificationAttempt.update({
        where: { id: attempt.id },
        data: {
          status: 'FAILED',
          errorCode: 'STUDENT_ID_ALREADY_LINKED',
          errorMessage: 'This Student ID is already linked to another SCEMS account.',
          completedAt: now,
        },
      });
      await prisma.user.update({
        where: { id: attempt.user.id },
        data: {
          verificationStatus: 'FAILED',
          lastVerificationErrorCode: 'STUDENT_ID_ALREADY_LINKED',
          lastVerificationError: 'This Student ID is already linked to another SCEMS account.',
        },
      });
      return;
    }

    // Ensure an unexpected DB/transaction error never leaves the student stuck in VERIFYING.
    await prisma.studentVerificationAttempt
      .update({
        where: { id: attempt.id },
        data: {
          status: 'FAILED',
          step1Matched: true,
          step2Matched: true,
          errorCode: 'INTERNAL_SAVE_ERROR',
          errorMessage:
            'Your ASTU record was verified, but saving it timed out. Please retry verification.',
          completedAt: new Date(),
        },
      })
      .catch(() => undefined);
    await prisma.user
      .update({
        where: { id: attempt.user.id },
        data: {
          verificationStatus: 'FAILED',
          lastVerificationErrorCode: 'INTERNAL_SAVE_ERROR',
          lastVerificationError:
            'Your ASTU record was verified, but saving it timed out. Please retry verification.',
        },
      })
      .catch(() => undefined);

    throw err;
  }
}
