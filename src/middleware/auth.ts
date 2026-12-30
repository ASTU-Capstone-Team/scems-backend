import type { RequestHandler } from 'express';
import { fromNodeHeaders } from 'better-auth/node';
import type { Role, VerificationStatus } from '@prisma/client';
import { auth } from '../config/auth.js';
import { AppError } from './errorHandler.js';

export const requireAuth: RequestHandler = async (req, _res, next) => {
  try {
    const result = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });

    if (!result) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
      return;
    }

    const user = result.user as typeof result.user & {
      role: Role;
      isActive?: boolean;
      verificationStatus?: VerificationStatus;
      verificationDeadlineAt?: Date | string | null;
      linkedStudentId?: string | null;
      serviceUnitId?: string | null;
      deptId?: string | null;
      collegeId?: string | null;
      entityId?: string | null;
    };

    if (user.isActive === false) {
      next(new AppError(403, 'ACCOUNT_DEACTIVATED', 'Your account has been deactivated'));
      return;
    }

    const deadlineRaw = user.verificationDeadlineAt;
    const verificationDeadlineAt = deadlineRaw
      ? deadlineRaw instanceof Date
        ? deadlineRaw
        : new Date(deadlineRaw)
      : null;

    req.user = {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      isActive: user.isActive ?? true,
      verificationStatus: user.verificationStatus ?? 'PENDING_VERIFICATION',
      verificationDeadlineAt,
      linkedStudentId: user.linkedStudentId ?? null,
      serviceUnitId: user.serviceUnitId ?? null,
      deptId: user.deptId ?? null,
      collegeId: user.collegeId ?? null,
      entityId: user.entityId ?? null,
    };

    req.session = {
      id: result.session.id,
      userId: result.session.userId,
      expiresAt: result.session.expiresAt,
    };

    next();
  } catch (error) {
    next(error);
  }
};
