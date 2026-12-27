import type { Role } from '@prisma/client';
import { AppError } from '../../middleware/errorHandler.js';
import type { AuthenticatedUser } from '../../types/express.js';

export const ADMIN_INVITABLE_ROLES: ReadonlySet<Role> = new Set([
  'REGISTRAR',
  'DEPT_HEAD',
  'SCHOOL_DEAN',
  'SERVICE_OFFICER',
  'DORMITORY_OFFICER',
]);

export interface InvitationTarget {
  role: Role;
  serviceUnitId?: string | null;
  deptId?: string | null;
  schoolId?: string | null;
  entityId?: string | null;
}

/**
 * Pure policy check enforcing who may invite which role and which scope FKs are required.
 */
export function validateInvitationTargetPolicy(
  inviter: Pick<AuthenticatedUser, 'role' | 'deptId' | 'schoolId'>,
  target: InvitationTarget,
): void {
  if (inviter.role === 'ADMIN') {
    if (!ADMIN_INVITABLE_ROLES.has(target.role)) {
      throw new AppError(
        400,
        'INVALID_INVITE_ROLE',
        `Admin cannot invite role ${target.role}. Entity validators are invited by Dept Heads or School Deans.`,
      );
    }

    if (target.role === 'REGISTRAR') {
      if (target.serviceUnitId || target.deptId || target.schoolId || target.entityId) {
        throw new AppError(
          400,
          'INVALID_SCOPE',
          'Registrar invitations must not include scope IDs',
        );
      }
      return;
    }

    if (target.role === 'SERVICE_OFFICER' || target.role === 'DORMITORY_OFFICER') {
      if (!target.serviceUnitId) {
        throw new AppError(
          400,
          'SCOPE_REQUIRED',
          `${target.role} invitation requires serviceUnitId`,
        );
      }
      return;
    }

    if (target.role === 'DEPT_HEAD') {
      if (!target.deptId) {
        throw new AppError(400, 'SCOPE_REQUIRED', 'DEPT_HEAD invitation requires deptId');
      }
      return;
    }

    if (target.role === 'SCHOOL_DEAN') {
      if (!target.schoolId) {
        throw new AppError(400, 'SCOPE_REQUIRED', 'SCHOOL_DEAN invitation requires schoolId');
      }
      return;
    }
  }

  if (inviter.role === 'DEPT_HEAD' || inviter.role === 'SCHOOL_DEAN') {
    if (target.role !== 'ENTITY_VALIDATOR') {
      throw new AppError(
        403,
        'FORBIDDEN',
        `${inviter.role} can only invite ENTITY_VALIDATOR accounts`,
      );
    }
    if (!target.entityId) {
      throw new AppError(400, 'SCOPE_REQUIRED', 'ENTITY_VALIDATOR invitation requires entityId');
    }
    if (inviter.role === 'DEPT_HEAD' && !inviter.deptId) {
      throw new AppError(403, 'SCOPE_NOT_ASSIGNED', 'Department Head account is missing deptId');
    }
    if (inviter.role === 'SCHOOL_DEAN' && !inviter.schoolId) {
      throw new AppError(403, 'SCOPE_NOT_ASSIGNED', 'School Dean account is missing schoolId');
    }
    return;
  }

  throw new AppError(403, 'FORBIDDEN', 'You do not have permission to send staff invitations');
}

export function canManageInvitationScope(
  actor: Pick<AuthenticatedUser, 'role' | 'deptId' | 'schoolId'>,
  invitation: {
    role: Role;
    entity?: { ownerType: string; deptId: string | null; schoolId: string | null } | null;
  },
): boolean {
  if (actor.role === 'ADMIN') {
    return ADMIN_INVITABLE_ROLES.has(invitation.role);
  }
  if (actor.role === 'DEPT_HEAD') {
    return (
      invitation.role === 'ENTITY_VALIDATOR' &&
      invitation.entity?.ownerType === 'DEPARTMENT' &&
      invitation.entity.deptId === actor.deptId
    );
  }
  if (actor.role === 'SCHOOL_DEAN') {
    return (
      invitation.role === 'ENTITY_VALIDATOR' &&
      invitation.entity?.ownerType === 'SCHOOL' &&
      invitation.entity.schoolId === actor.schoolId
    );
  }
  return false;
}
