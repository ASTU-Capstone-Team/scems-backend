import type { Role } from '@prisma/client';
import { AppError } from '../../middleware/errorHandler.js';

export interface RejectionReasonActor {
  role: Role;
  serviceUnitId: string | null;
}

/**
 * Deduplicates and trims alias strings while preserving order.
 */
export function normalizeAliases(aliases: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const raw of aliases) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(trimmed);
    }
  }

  return result;
}

/**
 * Resolves the target `serviceUnitId` when creating a predefined rejection reason.
 * - ADMIN may create global reasons (`null`) or unit-scoped reasons.
 * - SERVICE_OFFICER / DORMITORY_OFFICER may ONLY create reasons for their own assigned unit (BR-10).
 */
export function resolveCreateRejectionReasonScope(
  actor: RejectionReasonActor,
  requestedServiceUnitId?: string | null,
): string | null {
  if (actor.role === 'ADMIN') {
    return requestedServiceUnitId ?? null;
  }

  if (actor.role === 'SERVICE_OFFICER' || actor.role === 'DORMITORY_OFFICER') {
    if (!actor.serviceUnitId) {
      throw new AppError(
        403,
        'SCOPE_NOT_ASSIGNED',
        'Your account is missing its required serviceUnitId assignment',
      );
    }

    if (requestedServiceUnitId && requestedServiceUnitId !== actor.serviceUnitId) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Officers can only create rejection reasons for their own assigned unit',
      );
    }

    return actor.serviceUnitId;
  }

  throw new AppError(403, 'FORBIDDEN', 'You do not have permission to create rejection reasons');
}

/**
 * Verifies whether the actor may modify or deactivate an existing rejection reason.
 * - ADMIN can manage all rejection reasons.
 * - Officers can only manage reasons belonging to their own `serviceUnitId` (never global or other units).
 */
export function assertCanManageRejectionReason(
  actor: RejectionReasonActor,
  reasonServiceUnitId: string | null,
): void {
  if (actor.role === 'ADMIN') {
    return;
  }

  if (actor.role === 'SERVICE_OFFICER' || actor.role === 'DORMITORY_OFFICER') {
    if (!actor.serviceUnitId) {
      throw new AppError(
        403,
        'SCOPE_NOT_ASSIGNED',
        'Your account is missing its required serviceUnitId assignment',
      );
    }

    if (reasonServiceUnitId !== actor.serviceUnitId) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'You can only modify predefined rejection reasons belonging to your own unit',
      );
    }
    return;
  }

  throw new AppError(403, 'FORBIDDEN', 'You do not have permission to modify rejection reasons');
}
