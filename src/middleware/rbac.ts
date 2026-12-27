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
 * Enforces that an authenticated student has completed 1-to-1 Student ID verification (BR-11).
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

  if (!req.user.linkedStudentId) {
    next(
      new AppError(
        403,
        'IDENTITY_NOT_LINKED',
        'Please verify and link your Student ID before accessing clearance features',
      ),
    );
    return;
  }

  next();
};

export type UserScopeField = 'serviceUnitId' | 'deptId' | 'schoolId' | 'entityId';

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
