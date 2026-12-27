import type { Request } from 'express';
import { prisma } from '../../config/db.js';
import { studentSyncService } from '../../integrations/studentSync/prismaStudentSync.service.js';
import { AppError } from '../../middleware/errorHandler.js';
import { isPrismaUniqueError } from '../../utils/prismaErrors.js';
import { recordAudit } from '../audit/audit.service.js';
import type { VerifyIdentityInput } from './students.validation.js';

/**
 * Links an authenticated STUDENT account (e.g., first-time Google OAuth sign-in)
 * to a single campus Student record via StudentSyncService (BR-11).
 */
export async function verifyAndLinkStudentIdentity(
  userId: string,
  input: VerifyIdentityInput,
  req: Request,
) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, role: true, linkedStudentId: true },
  });

  if (!user) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User account not found');
  }

  if (user.role !== 'STUDENT') {
    throw new AppError(403, 'FORBIDDEN', 'Only student accounts can link a Student ID');
  }

  if (user.linkedStudentId) {
    throw new AppError(
      409,
      'IDENTITY_ALREADY_LINKED',
      'This account is already linked to a Student ID',
    );
  }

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

  try {
    await prisma.$transaction(async (tx) => {
      const existingLink = await tx.user.findUnique({
        where: { linkedStudentId: student.id },
        select: { id: true },
      });

      if (existingLink) {
        throw new AppError(
          409,
          'STUDENT_ID_ALREADY_LINKED',
          'This Student ID is already linked to another account',
        );
      }

      await tx.user.update({
        where: { id: userId },
        data: {
          linkedStudentId: student.id,
          name: student.fullName,
        },
      });

      await recordAudit(tx, {
        actorId: userId,
        actorRole: 'STUDENT',
        action: 'STUDENT_IDENTITY_LINKED',
        entityType: 'USER',
        entityId: userId,
        newValue: {
          linkedStudentId: student.id,
          studentId: student.studentId,
        },
        req,
      });
    });
  } catch (err) {
    if (isPrismaUniqueError(err)) {
      throw new AppError(
        409,
        'STUDENT_ID_ALREADY_LINKED',
        'This Student ID is already linked to another account',
      );
    }
    throw err;
  }

  return prisma.student.findUnique({
    where: { id: student.id },
    select: {
      id: true,
      studentId: true,
      fullName: true,
      category: true,
      yearLevel: true,
      hasJoinedDepartment: true,
      isDormResident: true,
      academicStatus: true,
      school: { select: { id: true, code: true, name: true } },
      department: { select: { id: true, code: true, name: true } },
    },
  });
}
