import type { Request } from 'express';
import { APIError } from 'better-auth/api';
import { fromNodeHeaders } from 'better-auth/node';
import { auth } from '../../config/auth.js';
import { DEFAULT_TX_OPTIONS, prisma } from '../../config/db.js';
import { env } from '../../config/env.js';
import { AppError } from '../../middleware/errorHandler.js';
import { recordAudit } from '../audit/audit.service.js';
import type { RegisterStudentInput } from './auth.validation.js';

export async function getCurrentUserProfile(userId: string) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      name: true,
      phone: true,
      officeLocation: true,
      image: true,
      role: true,
      isActive: true,
      verificationStatus: true,
      verificationDeadlineAt: true,
      verifiedAt: true,
      verificationAttempts: true,
      lastVerificationAttemptAt: true,
      lastVerificationErrorCode: true,
      lastVerificationError: true,
      linkedStudentId: true,
      serviceUnitId: true,
      deptId: true,
      collegeId: true,
      entityId: true,
      createdAt: true,
      linkedStudent: {
        select: {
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
          portalStatusRaw: true,
          portalDepartmentRaw: true,
          portalBatchRaw: true,
          photoUrl: true,
          portalVerifiedAt: true,
          verificationSource: true,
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
      serviceUnit: { select: { id: true, code: true, name: true, isDormitory: true } },
      department: { select: { id: true, code: true, name: true } },
      college: { select: { id: true, code: true, name: true, isDivision: true } },
      clearanceEntity: { select: { id: true, name: true, ownerType: true } },
    },
  });

  if (!user) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User profile not found');
  }

  const needsVerification =
    user.role === 'STUDENT' && (user.verificationStatus !== 'VERIFIED' || !user.linkedStudentId);

  return {
    ...user,
    needsIdentityLink: needsVerification,
    needsVerification,
  };
}

/**
 * Step 1: Creates a PENDING_VERIFICATION student account using email + password.
 * Works for ALL ASTU students including new students never imported into SCEMS.
 * They must complete portal verification within VERIFICATION_DEADLINE_HOURS (72h).
 */
export async function registerStudentAccount(input: RegisterStudentInput, req: Request) {
  const normalizedEmail = input.email.trim().toLowerCase();

  const existingByEmail = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    select: { id: true },
  });
  if (existingByEmail) {
    throw new AppError(409, 'EMAIL_ALREADY_EXISTS', 'An account with this email already exists');
  }

  const provisionalName = input.name?.trim() || normalizedEmail.split('@')[0] || 'Student';

  let signUpResult: { headers: Headers; response: { user: { id: string; email: string } } };
  try {
    signUpResult = await auth.api.signUpEmail({
      headers: fromNodeHeaders(req.headers),
      returnHeaders: true,
      body: {
        email: normalizedEmail,
        password: input.password,
        name: provisionalName,
        ...(input.phone ? { phone: input.phone } : {}),
      },
    });
  } catch (err) {
    if (err instanceof APIError) {
      throw new AppError(400, 'SIGN_UP_FAILED', err.message);
    }
    throw err;
  }

  const createdUserId = signUpResult.response.user.id;
  const deadline = new Date(Date.now() + env.VERIFICATION_DEADLINE_HOURS * 60 * 60 * 1000);

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: createdUserId },
      data: {
        role: 'STUDENT',
        verificationStatus: 'PENDING_VERIFICATION',
        verificationDeadlineAt: deadline,
      },
    });

    await recordAudit(tx, {
      actorId: createdUserId,
      actorRole: 'STUDENT',
      action: 'STUDENT_REGISTERED_PENDING',
      entityType: 'USER',
      entityId: createdUserId,
      newValue: {
        email: normalizedEmail,
        verificationStatus: 'PENDING_VERIFICATION',
        verificationDeadlineAt: deadline.toISOString(),
      },
      req,
    });
  }, DEFAULT_TX_OPTIONS);

  const profile = await getCurrentUserProfile(createdUserId);
  return { profile, headers: signUpResult.headers };
}
