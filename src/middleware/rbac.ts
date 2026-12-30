import type { Role } from '@prisma/client';
import type { RequestHandler } from 'express';
import { AppError } from './errorHandler.js';

/**
 * Restricts access to users holding one of the permitted roles.
 * Must be mounted after `requireAuth`.
 */
export function requireRole(...allowedRoles: Role[]): RequestHandler {
  const roleSet = new Set<Role>(allowedRoles);

  return (req, _res, next) => {
    if (!req.user) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
      return;
    }

    if (!roleSet.has(req.user.role)) {
      next(new AppError(403, 'FORBIDDEN', 'You do not have permission to perform this action'));
      return;
    }

    next();
  };
}

/**
 * Enforces that an authenticated student has passed ASTU portal verification
 * and holds a 1-to-1 linked Student record (BR-11).
 */
export const requireVerifiedStudent: RequestHandler = (req, _res, next) => {
  if (!req.user) {
    next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
    return;
  }

  if (req.user.role !== 'STUDENT') {
    next(new AppError(403, 'FORBIDDEN', 'Student access required'));
    return;
  }

  if (
    req.user.verificationStatus !== 'VERIFIED' &&
    req.user.verificationDeadlineAt &&
    req.user.verificationDeadlineAt <= new Date()
  ) {
    next(
      new AppError(
        403,
        'VERIFICATION_EXPIRED',
        'Your 72-hour verification window has expired. Please register again.',
      ),
    );
    return;
  }

  if (req.user.verificationStatus === 'VERIFYING') {
    next(
      new AppError(
        403,
        'VERIFICATION_IN_PROGRESS',
        'Your student identity verification is currently in progress. Please check back shortly.',
      ),
    );
    return;
  }

  if (req.user.verificationStatus === 'FAILED') {
    next(
      new AppError(
        403,
        'VERIFICATION_FAILED',
        'Your last identity verification attempt failed. Please retry with corrected details.',
      ),
    );
    return;
  }

  if (req.user.verificationStatus === 'EXPIRED') {
    next(
      new AppError(
        403,
        'VERIFICATION_EXPIRED',
        'Your 72-hour verification window has expired. Please register again.',
      ),
    );
    return;
  }

  if (req.user.verificationStatus !== 'VERIFIED' || !req.user.linkedStudentId) {
    next(
      new AppError(
        403,
        'IDENTITY_NOT_LINKED',
        'Please verify your official campus name and Student ID before accessing clearance features',
      ),
    );
    return;
  }

  next();
};

export type UserScopeField = 'serviceUnitId' | 'deptId' | 'collegeId' | 'entityId';

/**
 * Guarantees the authenticated staff member has the expected scope assignment
 * (prevents unscoped queries per BR-10).
 */
export function requireScopeAssignment(field: UserScopeField): RequestHandler {
  return (req, _res, next) => {
    if (!req.user) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
      return;
    }

    if (!req.user[field]) {
      next(
        new AppError(
          403,
          'SCOPE_NOT_ASSIGNED',
          `Your account is missing its required ${field} assignment`,
        ),
      );
      return;
    }

    next();
  };
}
