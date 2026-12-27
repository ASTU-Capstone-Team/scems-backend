import type { Request } from 'express';
import { APIError } from 'better-auth/api';
import { fromNodeHeaders } from 'better-auth/node';
import { auth } from '../../config/auth.js';
import { prisma } from '../../config/db.js';
import { studentSyncService } from '../../integrations/studentSync/prismaStudentSync.service.js';
import { AppError } from '../../middleware/errorHandler.js';
import { isPrismaUniqueError } from '../../utils/prismaErrors.js';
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
      linkedStudentId: true,
      serviceUnitId: true,
      deptId: true,
      schoolId: true,
      entityId: true,
      createdAt: true,
      linkedStudent: {
        select: {
          id: true,
          studentId: true,
          fullName: true,
          category: true,
          yearLevel: true,
          schoolId: true,
          deptId: true,
          hasJoinedDepartment: true,
          isDormResident: true,
          academicStatus: true,
          exitFlag: true,
          school: { select: { id: true, code: true, name: true } },
          department: { select: { id: true, code: true, name: true } },
        },
      },
      serviceUnit: { select: { id: true, code: true, name: true, isDormitory: true } },
      department: { select: { id: true, code: true, name: true } },
      school: { select: { id: true, code: true, name: true } },
      clearanceEntity: { select: { id: true, name: true, ownerType: true } },
    },
  });

  if (!user) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User profile not found');
  }

  return {
    ...user,
    needsIdentityLink: user.role === 'STUDENT' && !user.linkedStudentId,
  };
}

/**
 * Registers a student via email/password ONLY after verifying Student ID + full name
 * against StudentSyncService and checking the 1-to-1 Student ID uniqueness rule (BR-11).
 */
export async function registerStudentAccount(input: RegisterStudentInput, req: Request) {
  const normalizedEmail = input.email.trim().toLowerCase();

  // 1. Verify against campus mirror (prevents junk accounts from invalid IDs)
  const verification = await studentSyncService.verifyStudentIdentity(
    input.studentId,
    input.fullName,
  );
  if (!verification.matched || !verification.student) {
    const message =
      verification.reason === 'NAME_MISMATCH'
        ? 'Full name does not match the campus record for this Student ID'
        : 'Student ID was not found in the ASTU campus roster';
    throw new AppError(400, 'IDENTITY_VERIFICATION_FAILED', message);
  }

  const student = verification.student;

  // 2. Enforce 1-to-1 uniqueness before account creation
  const [existingByStudent, existingByEmail] = await Promise.all([
    prisma.user.findUnique({ where: { linkedStudentId: student.id }, select: { id: true } }),
    prisma.user.findUnique({ where: { email: normalizedEmail }, select: { id: true } }),
  ]);

  if (existingByStudent) {
    throw new AppError(
      409,
      'STUDENT_ID_ALREADY_LINKED',
      'This Student ID is already linked to another account',
    );
  }

  if (existingByEmail) {
    throw new AppError(409, 'EMAIL_ALREADY_EXISTS', 'An account with this email already exists');
  }

  // 3. Create auth user + credential account through Better Auth (hashes password & starts session)
  let signUpResult: { headers: Headers; response: { user: { id: string; email: string } } };
  try {
    signUpResult = await auth.api.signUpEmail({
      headers: fromNodeHeaders(req.headers),
      returnHeaders: true,
      body: {
        email: normalizedEmail,
        password: input.password,
        name: student.fullName,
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

  // 4. Atomically link Student ID and record audit event; clean up orphan user if race loses
  try {
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: createdUserId },
        data: {
          linkedStudentId: student.id,
          role: 'STUDENT',
        },
      });

      await recordAudit(tx, {
        actorId: createdUserId,
        actorRole: 'STUDENT',
        action: 'STUDENT_REGISTERED',
        entityType: 'USER',
        entityId: createdUserId,
        newValue: {
          email: normalizedEmail,
          linkedStudentId: student.id,
          studentId: student.studentId,
        },
        req,
      });
    });
  } catch (err) {
    await prisma.user.delete({ where: { id: createdUserId } }).catch(() => undefined);
    if (isPrismaUniqueError(err)) {
      throw new AppError(
        409,
        'STUDENT_ID_ALREADY_LINKED',
        'This Student ID is already linked to another account',
      );
    }
    throw err;
  }

  const profile = await getCurrentUserProfile(createdUserId);
  return { profile, headers: signUpResult.headers };
}
