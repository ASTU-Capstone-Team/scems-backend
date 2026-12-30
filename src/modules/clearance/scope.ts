import type { Prisma } from '@prisma/client';
import { AppError } from '../../middleware/errorHandler.js';
import type { AuthenticatedUser } from '../../types/express.js';

/** The officer's own unit. Never taken from the client (BR-10). */
export function requireOfficerUnit(user: AuthenticatedUser): string {
  if (!user.serviceUnitId) {
    throw new AppError(
      403,
      'SCOPE_NOT_ASSIGNED',
      'Your account is not assigned to a clearance unit',
    );
  }
  return user.serviceUnitId;
}

/**
 * Which clearance steps a staff member may see and act on.
 * Later tracks add validators, department heads and deans here.
 */
export function stepScopeFor(user: AuthenticatedUser): Prisma.ClearanceStepWhereInput {
  switch (user.role) {
    case 'SERVICE_OFFICER':
    case 'DORMITORY_OFFICER':
      return {
        serviceUnitId: requireOfficerUnit(user),
        stageType: { in: ['SERVICE', 'DORMITORY'] },
      };
    default:
      throw new AppError(403, 'FORBIDDEN', 'You do not have a clearance queue');
  }
}
