import type { Role } from '@prisma/client';
import { AppError } from '../../middleware/errorHandler.js';

export interface UserScopeInput {
  serviceUnitId?: string | null;
  deptId?: string | null;
  collegeId?: string | null;
  entityId?: string | null;
}

export interface NormalizedUserScope {
  serviceUnitId: string | null;
  deptId: string | null;
  collegeId: string | null;
  entityId: string | null;
}

export function assertCanChangeUserStatus(
  actorId: string,
  targetUserId: string,
  nextIsActive: boolean,
): void {
  if (actorId === targetUserId && !nextIsActive) {
    throw new AppError(
      400,
      'SELF_DEACTIVATION_FORBIDDEN',
      'Administrators cannot deactivate their own account',
    );
  }
}

/**
 * Validates and normalizes scope fields against the target user's Role (BR-10 / BR-12).
 * Rejects mismatched or extra scope fields so stale scopes cannot linger on a user record.
 */
export function normalizeAndValidateUserScope(
  role: Role,
  input: UserScopeInput,
): NormalizedUserScope {
  const normalized: NormalizedUserScope = {
    serviceUnitId: input.serviceUnitId ?? null,
    deptId: input.deptId ?? null,
    collegeId: input.collegeId ?? null,
    entityId: input.entityId ?? null,
  };

  switch (role) {
    case 'STUDENT':
    case 'ADMIN':
    case 'REGISTRAR': {
      if (
        normalized.serviceUnitId ||
        normalized.deptId ||
        normalized.collegeId ||
        normalized.entityId
      ) {
        throw new AppError(
          400,
          'INVALID_SCOPE',
          `${role} accounts do not take unit, department, college, or entity scope assignments`,
        );
      }
      return normalized;
    }

    case 'SERVICE_OFFICER':
    case 'DORMITORY_OFFICER': {
      if (!normalized.serviceUnitId) {
        throw new AppError(400, 'SCOPE_REQUIRED', `${role} requires a serviceUnitId assignment`);
      }
      if (normalized.deptId || normalized.collegeId || normalized.entityId) {
        throw new AppError(400, 'INVALID_SCOPE', `${role} can only be assigned to a serviceUnitId`);
      }
      return normalized;
    }

    case 'DEPT_HEAD': {
      if (!normalized.deptId) {
        throw new AppError(400, 'SCOPE_REQUIRED', 'DEPT_HEAD requires a deptId assignment');
      }
      if (normalized.serviceUnitId || normalized.collegeId || normalized.entityId) {
        throw new AppError(400, 'INVALID_SCOPE', 'DEPT_HEAD can only be assigned to a deptId');
      }
      return normalized;
    }

    case 'COLLEGE_DEAN': {
      if (!normalized.collegeId) {
        throw new AppError(400, 'SCOPE_REQUIRED', 'COLLEGE_DEAN requires a collegeId assignment');
      }
      if (normalized.serviceUnitId || normalized.deptId || normalized.entityId) {
        throw new AppError(
          400,
          'INVALID_SCOPE',
          'COLLEGE_DEAN can only be assigned to a collegeId',
        );
      }
      return normalized;
    }

    case 'ENTITY_VALIDATOR': {
      if (!normalized.entityId) {
        throw new AppError(
          400,
          'SCOPE_REQUIRED',
          'ENTITY_VALIDATOR requires an entityId assignment',
        );
      }
      if (normalized.serviceUnitId || normalized.deptId || normalized.collegeId) {
        throw new AppError(
          400,
          'INVALID_SCOPE',
          'ENTITY_VALIDATOR can only be assigned to an entityId',
        );
      }
      return normalized;
    }
  }
}
