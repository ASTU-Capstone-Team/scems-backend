import type { Prisma } from '@prisma/client';
import type { Request } from 'express';
import { DEFAULT_TX_OPTIONS, prisma } from '../../config/db.js';
import { env } from '../../config/env.js';
import {
  inferEnrollmentFromStudentId,
  normalizeStudentId,
} from '../../integrations/portalVerification/portalMapper.js';
import {
  kickVerificationQueueWorker,
  portalCircuitBreaker,
} from '../../integrations/portalVerification/verificationQueue.service.js';
import { AppError } from '../../middleware/errorHandler.js';
import type { AuthenticatedUser } from '../../types/express.js';
import { buildPaginationMeta, resolvePagination } from '../../utils/pagination.js';
import { recordAudit } from '../audit/audit.service.js';
import type {
  ConfirmStudentProfileInput,
  ListAdminStudentsQuery,
  UpdateAdminStudentInput,
  VerifyIdentityInput,
} from './students.validation.js';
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

  const attempt = await prisma.$transaction(async (tx) => {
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
  }, DEFAULT_TX_OPTIONS);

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
          admissionYearStart: true,
          registrationStatus: true,
          isDormResident: true,
          profileConfirmedAt: true,
          profileOverrideFlag: true,
          college: {
            select: {
              id: true,
              code: true,
              name: true,
              programDurationYears: true,
              isDivision: true,
            },
          },
          department: {
            select: { id: true, code: true, name: true, programDurationYears: true },
          },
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

/**
 * Post-verification academic profile confirmation (College, Department, Year Level, Category).
 * Dormitory residency & REGULAR/POSTGRADUATE categories are enforced from Student ID prefix
 * (UGR -> REGULAR + dorm true, PGR -> POSTGRADUATE + dorm true, other -> dorm false).
 */
export async function confirmStudentProfile(
  userId: string,
  input: ConfirmStudentProfileInput,
  req: Request,
) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      role: true,
      linkedStudentId: true,
      linkedStudent: {
        select: {
          id: true,
          studentId: true,
          collegeId: true,
          deptId: true,
          yearLevel: true,
          category: true,
          isDormResident: true,
          hasJoinedDepartment: true,
        },
      },
    },
  });

  if (!user?.linkedStudent) {
    throw new AppError(404, 'STUDENT_NOT_LINKED', 'No linked student record found');
  }

  const college = await prisma.college.findUnique({
    where: { id: input.collegeId },
    select: { id: true, code: true, name: true, isActive: true, isDivision: true },
  });
  if (!college || !college.isActive) {
    throw new AppError(404, 'COLLEGE_NOT_FOUND', 'Active college not found');
  }

  const requestedDeptId = input.deptId ?? null;
  if (requestedDeptId) {
    const dept = await prisma.department.findUnique({
      where: { id: requestedDeptId },
      select: { id: true, collegeId: true, isActive: true },
    });
    if (!dept || !dept.isActive) {
      throw new AppError(404, 'DEPARTMENT_NOT_FOUND', 'Active department not found');
    }
    if (dept.collegeId !== college.id) {
      throw new AppError(
        400,
        'DEPARTMENT_COLLEGE_MISMATCH',
        'Selected department does not belong to the selected college',
      );
    }
  }

  const existing = user.linkedStudent;
  const enrollmentFromId = inferEnrollmentFromStudentId(existing.studentId);
  const resolvedCategory = enrollmentFromId.category ?? input.category ?? existing.category;
  if (!resolvedCategory) {
    throw new AppError(
      400,
      'CATEGORY_REQUIRED',
      'Please select your study category (EXTENSION, POSTGRADUATE, or PHD)',
    );
  }

  const overrodePortalValue =
    (existing.collegeId !== null && existing.collegeId !== college.id) ||
    (existing.deptId !== null && existing.deptId !== requestedDeptId) ||
    (existing.yearLevel !== null && existing.yearLevel !== input.yearLevel);

  const now = new Date();
  return prisma.$transaction(async (tx) => {
    const updated = await tx.student.update({
      where: { id: existing.id },
      data: {
        collegeId: college.id,
        deptId: requestedDeptId,
        hasJoinedDepartment: requestedDeptId !== null,
        yearLevel: input.yearLevel,
        category: resolvedCategory,
        isDormResident: enrollmentFromId.isDormResident,
        profileConfirmedAt: now,
        profileOverrideFlag: overrodePortalValue ? true : undefined,
      },
      select: {
        id: true,
        studentId: true,
        fullName: true,
        collegeId: true,
        deptId: true,
        hasJoinedDepartment: true,
        yearLevel: true,
        admissionYearStart: true,
        registrationStatus: true,
        category: true,
        isDormResident: true,
        academicStatus: true,
        profileConfirmedAt: true,
        profileOverrideFlag: true,
        college: {
          select: {
            id: true,
            code: true,
            name: true,
            programDurationYears: true,
            isDivision: true,
          },
        },
        department: {
          select: { id: true, code: true, name: true, programDurationYears: true },
        },
      },
    });

    await recordAudit(tx, {
      actorId: user.id,
      actorRole: user.role,
      action: overrodePortalValue
        ? 'STUDENT_PROFILE_CONFIRMED_WITH_OVERRIDE'
        : 'STUDENT_PROFILE_CONFIRMED',
      entityType: 'STUDENT',
      entityId: existing.id,
      oldValue: {
        collegeId: existing.collegeId,
        deptId: existing.deptId,
        yearLevel: existing.yearLevel,
        category: existing.category,
        isDormResident: existing.isDormResident,
      },
      newValue: {
        collegeId: updated.collegeId,
        deptId: updated.deptId,
        yearLevel: updated.yearLevel,
        category: updated.category,
        isDormResident: updated.isDormResident,
        profileOverrideFlag: updated.profileOverrideFlag,
      },
      req,
    });

    return updated;
  }, DEFAULT_TX_OPTIONS);
}

/**
 * Returns active colleges/divisions and their active departments so verified students
 * can review and confirm their academic profile via DB-backed dropdowns.
 */
export async function listAcademicUnits() {
  return prisma.college.findMany({
    where: { isActive: true },
    orderBy: [{ isDivision: 'asc' }, { name: 'asc' }],
    select: {
      id: true,
      code: true,
      name: true,
      programDurationYears: true,
      isDivision: true,
      departments: {
        where: { isActive: true },
        orderBy: { name: 'asc' },
        select: {
          id: true,
          code: true,
          name: true,
          programDurationYears: true,
        },
      },
    },
  });
}

const adminStudentSelect = {
  id: true,
  studentId: true,
  fullName: true,
  category: true,
  yearLevel: true,
  admissionYearStart: true,
  registrationStatus: true,
  collegeId: true,
  deptId: true,
  hasJoinedDepartment: true,
  isDormResident: true,
  academicStatus: true,
  exitFlag: true,
  profileConfirmedAt: true,
  profileOverrideFlag: true,
  portalDepartmentRaw: true,
  portalBatchRaw: true,
  portalStatusRaw: true,
  portalVerifiedAt: true,
  verificationSource: true,
  importedAt: true,
  createdAt: true,
  updatedAt: true,
  college: {
    select: {
      id: true,
      code: true,
      name: true,
      programDurationYears: true,
      isDivision: true,
    },
  },
  department: {
    select: {
      id: true,
      code: true,
      name: true,
      collegeId: true,
      programDurationYears: true,
    },
  },
  userAccount: {
    select: {
      id: true,
      email: true,
      name: true,
      isActive: true,
      verificationStatus: true,
    },
  },
} satisfies Prisma.StudentSelect;

export async function listAdminStudents(query: ListAdminStudentsQuery) {
  const { page, pageSize, skip, take } = resolvePagination(query.page, query.pageSize);
  const search = query.search?.trim();

  const where: Prisma.StudentWhereInput = {
    ...(query.collegeId ? { collegeId: query.collegeId } : {}),
    ...(query.deptId ? { deptId: query.deptId } : {}),
    ...(query.category ? { category: query.category } : {}),
    ...(query.academicStatus ? { academicStatus: query.academicStatus } : {}),
    ...(query.profileOverrideFlag !== undefined
      ? { profileOverrideFlag: query.profileOverrideFlag }
      : {}),
    ...(query.isDormResident !== undefined ? { isDormResident: query.isDormResident } : {}),
    ...(search
      ? {
          OR: [
            { studentId: { contains: search, mode: 'insensitive' } },
            { fullName: { contains: search, mode: 'insensitive' } },
            { userAccount: { is: { email: { contains: search, mode: 'insensitive' } } } },
          ],
        }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.student.findMany({
      where,
      select: adminStudentSelect,
      orderBy: [{ profileOverrideFlag: 'desc' }, { updatedAt: 'desc' }, { studentId: 'asc' }],
      skip,
      take,
    }),
    prisma.student.count({ where }),
  ]);

  return {
    items,
    meta: buildPaginationMeta(page, pageSize, total),
  };
}

export async function updateAdminStudent(
  actor: AuthenticatedUser,
  studentRecordId: string,
  input: UpdateAdminStudentInput,
  req: Request,
) {
  const existing = await prisma.student.findUnique({
    where: { id: studentRecordId },
    select: {
      id: true,
      studentId: true,
      fullName: true,
      collegeId: true,
      deptId: true,
      hasJoinedDepartment: true,
      category: true,
      yearLevel: true,
      admissionYearStart: true,
      isDormResident: true,
      academicStatus: true,
      registrationStatus: true,
      profileOverrideFlag: true,
    },
  });

  if (!existing) {
    throw new AppError(404, 'STUDENT_NOT_FOUND', 'Student record not found');
  }

  const nextCollegeId = input.collegeId !== undefined ? input.collegeId : existing.collegeId;
  const nextDeptId = input.deptId !== undefined ? input.deptId : existing.deptId;

  if (nextCollegeId) {
    const college = await prisma.college.findUnique({
      where: { id: nextCollegeId },
      select: { id: true, isActive: true },
    });
    if (!college) {
      throw new AppError(404, 'COLLEGE_NOT_FOUND', 'College not found');
    }
    if (
      input.collegeId !== undefined &&
      input.collegeId !== existing.collegeId &&
      !college.isActive
    ) {
      throw new AppError(400, 'COLLEGE_INACTIVE', 'Selected college is inactive');
    }
  }

  if (nextDeptId) {
    const dept = await prisma.department.findUnique({
      where: { id: nextDeptId },
      select: { id: true, collegeId: true, isActive: true },
    });
    if (!dept) {
      throw new AppError(404, 'DEPARTMENT_NOT_FOUND', 'Department not found');
    }
    if (input.deptId !== undefined && input.deptId !== existing.deptId && !dept.isActive) {
      throw new AppError(400, 'DEPARTMENT_INACTIVE', 'Selected department is inactive');
    }
    if (!nextCollegeId || dept.collegeId !== nextCollegeId) {
      throw new AppError(
        400,
        'DEPARTMENT_COLLEGE_MISMATCH',
        'Selected department does not belong to the selected college',
      );
    }
  }

  const hasJoinedDepartment = nextDeptId !== null;
  const isClearingOverride =
    existing.profileOverrideFlag === true && input.profileOverrideFlag === false;

  return prisma.$transaction(async (tx) => {
    const updated = await tx.student.update({
      where: { id: existing.id },
      data: {
        ...(input.fullName !== undefined ? { fullName: input.fullName } : {}),
        ...(input.collegeId !== undefined ? { collegeId: input.collegeId } : {}),
        ...(input.deptId !== undefined ? { deptId: input.deptId } : {}),
        hasJoinedDepartment,
        ...(input.category !== undefined ? { category: input.category } : {}),
        ...(input.yearLevel !== undefined ? { yearLevel: input.yearLevel } : {}),
        ...(input.admissionYearStart !== undefined
          ? { admissionYearStart: input.admissionYearStart }
          : {}),
        ...(input.isDormResident !== undefined ? { isDormResident: input.isDormResident } : {}),
        ...(input.academicStatus !== undefined ? { academicStatus: input.academicStatus } : {}),
        ...(input.registrationStatus !== undefined
          ? { registrationStatus: input.registrationStatus }
          : {}),
        ...(input.profileOverrideFlag !== undefined
          ? { profileOverrideFlag: input.profileOverrideFlag }
          : {}),
      },
      select: adminStudentSelect,
    });

    await recordAudit(tx, {
      actorId: actor.id,
      actorRole: actor.role,
      action: isClearingOverride ? 'STUDENT_OVERRIDE_REVIEWED' : 'STUDENT_MAPPING_UPDATED',
      entityType: 'STUDENT',
      entityId: existing.id,
      oldValue: {
        fullName: existing.fullName,
        collegeId: existing.collegeId,
        deptId: existing.deptId,
        hasJoinedDepartment: existing.hasJoinedDepartment,
        category: existing.category,
        yearLevel: existing.yearLevel,
        admissionYearStart: existing.admissionYearStart,
        isDormResident: existing.isDormResident,
        academicStatus: existing.academicStatus,
        registrationStatus: existing.registrationStatus,
        profileOverrideFlag: existing.profileOverrideFlag,
      },
      newValue: {
        fullName: updated.fullName,
        collegeId: updated.collegeId,
        deptId: updated.deptId,
        hasJoinedDepartment: updated.hasJoinedDepartment,
        category: updated.category,
        yearLevel: updated.yearLevel,
        admissionYearStart: updated.admissionYearStart,
        isDormResident: updated.isDormResident,
        academicStatus: updated.academicStatus,
        registrationStatus: updated.registrationStatus,
        profileOverrideFlag: updated.profileOverrideFlag,
      },
      req,
    });

    return updated;
  }, DEFAULT_TX_OPTIONS);
}
