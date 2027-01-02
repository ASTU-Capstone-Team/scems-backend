import type { Prisma } from '@prisma/client';
import type { Request } from 'express';
import { DEFAULT_TX_OPTIONS, prisma } from '../../config/db.js';
import { AppError } from '../../middleware/errorHandler.js';
import type { AuthenticatedUser } from '../../types/express.js';
import { buildPaginationMeta, resolvePagination } from '../../utils/pagination.js';
import { isPrismaUniqueError } from '../../utils/prismaErrors.js';
import { recordAudit } from '../audit/audit.service.js';
import { assertCanChangeUserStatus, normalizeAndValidateUserScope } from './users.policy.js';
import type {
  ListAdminUsersQuery,
  UpdateAdminUserScopeInput,
  UpdateAdminUserStatusInput,
} from './users.validation.js';

const adminUserSelect = {
  id: true,
  email: true,
  name: true,
  phone: true,
  officeLocation: true,
  role: true,
  isActive: true,
  verificationStatus: true,
  verificationDeadlineAt: true,
  verifiedAt: true,
  linkedStudentId: true,
  serviceUnitId: true,
  deptId: true,
  collegeId: true,
  entityId: true,
  createdAt: true,
  updatedAt: true,
  linkedStudent: {
    select: {
      id: true,
      studentId: true,
      fullName: true,
      category: true,
      yearLevel: true,
      academicStatus: true,
      isDormResident: true,
    },
  },
  serviceUnit: { select: { id: true, code: true, name: true, isDormitory: true } },
  department: { select: { id: true, code: true, name: true, collegeId: true } },
  college: { select: { id: true, code: true, name: true, isDivision: true } },
  clearanceEntity: {
    select: { id: true, name: true, ownerType: true, deptId: true, collegeId: true },
  },
} satisfies Prisma.UserSelect;

export async function listAdminUsers(query: ListAdminUsersQuery) {
  const { page, pageSize, skip, take } = resolvePagination(query.page, query.pageSize);
  const search = query.search?.trim();

  const where: Prisma.UserWhereInput = {
    ...(query.role ? { role: query.role } : {}),
    ...(query.isActive !== undefined ? { isActive: query.isActive } : {}),
    ...(query.verificationStatus ? { verificationStatus: query.verificationStatus } : {}),
    ...(search
      ? {
          OR: [
            { name: { contains: search, mode: 'insensitive' } },
            { email: { contains: search, mode: 'insensitive' } },
            { linkedStudent: { is: { studentId: { contains: search, mode: 'insensitive' } } } },
            { linkedStudent: { is: { fullName: { contains: search, mode: 'insensitive' } } } },
          ],
        }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.user.findMany({
      where,
      select: adminUserSelect,
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      skip,
      take,
    }),
    prisma.user.count({ where }),
  ]);

  return {
    items,
    meta: buildPaginationMeta(page, pageSize, total),
  };
}

export async function getAdminScopeOptions() {
  const [colleges, departments, serviceUnits, entities] = await Promise.all([
    prisma.college.findMany({
      where: { isActive: true },
      orderBy: [{ isDivision: 'asc' }, { name: 'asc' }],
      select: {
        id: true,
        code: true,
        name: true,
        programDurationYears: true,
        isDivision: true,
      },
    }),
    prisma.department.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
      select: {
        id: true,
        code: true,
        name: true,
        collegeId: true,
        programDurationYears: true,
      },
    }),
    prisma.serviceUnit.findMany({
      where: { isActive: true },
      orderBy: [{ displayOrder: 'asc' }, { name: 'asc' }],
      select: {
        id: true,
        code: true,
        name: true,
        isDormitory: true,
        displayOrder: true,
      },
    }),
    prisma.clearanceEntity.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        ownerType: true,
        deptId: true,
        collegeId: true,
      },
    }),
  ]);

  return { colleges, departments, serviceUnits, entities };
}

export async function updateAdminUserStatus(
  actor: AuthenticatedUser,
  targetUserId: string,
  input: UpdateAdminUserStatusInput,
  req: Request,
) {
  assertCanChangeUserStatus(actor.id, targetUserId, input.isActive);

  const target = await prisma.user.findUnique({
    where: { id: targetUserId },
    select: { id: true, role: true, isActive: true, entityId: true, email: true },
  });

  if (!target) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User account not found');
  }

  // BR-12: Re-activating an ENTITY_VALIDATOR cannot collide with another active validator on that entity.
  if (input.isActive && target.entityId) {
    const conflictingValidator = await prisma.user.findFirst({
      where: {
        entityId: target.entityId,
        isActive: true,
        id: { not: target.id },
      },
      select: { id: true, email: true },
    });

    if (conflictingValidator) {
      throw new AppError(
        409,
        'ENTITY_ALREADY_HAS_VALIDATOR',
        'Cannot activate this user because their assigned entity already has an active validator (BR-12)',
      );
    }
  }

  try {
    return await prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: { id: target.id },
        data: { isActive: input.isActive },
        select: adminUserSelect,
      });

      if (!input.isActive) {
        await tx.session.deleteMany({ where: { userId: target.id } });
      }

      await recordAudit(tx, {
        actorId: actor.id,
        actorRole: actor.role,
        action: input.isActive ? 'USER_ACTIVATED' : 'USER_DEACTIVATED',
        entityType: 'USER',
        entityId: target.id,
        oldValue: { isActive: target.isActive },
        newValue: { isActive: updated.isActive, email: target.email },
        req,
      });

      return updated;
    }, DEFAULT_TX_OPTIONS);
  } catch (err) {
    if (isPrismaUniqueError(err)) {
      throw new AppError(
        409,
        'ENTITY_ALREADY_HAS_VALIDATOR',
        'This entity already has an active validator assigned (BR-12)',
      );
    }
    throw err;
  }
}

export async function updateAdminUserScope(
  actor: AuthenticatedUser,
  targetUserId: string,
  input: UpdateAdminUserScopeInput,
  req: Request,
) {
  const target = await prisma.user.findUnique({
    where: { id: targetUserId },
    select: {
      id: true,
      role: true,
      isActive: true,
      serviceUnitId: true,
      deptId: true,
      collegeId: true,
      entityId: true,
    },
  });

  if (!target) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User account not found');
  }

  const normalizedScope = normalizeAndValidateUserScope(target.role, input);

  if (normalizedScope.serviceUnitId) {
    const unit = await prisma.serviceUnit.findUnique({
      where: { id: normalizedScope.serviceUnitId },
      select: { id: true, isDormitory: true, isActive: true },
    });
    if (!unit || !unit.isActive) {
      throw new AppError(404, 'SERVICE_UNIT_NOT_FOUND', 'Active service unit not found');
    }
    if (target.role === 'DORMITORY_OFFICER' && !unit.isDormitory) {
      throw new AppError(
        400,
        'INVALID_SERVICE_UNIT',
        'DORMITORY_OFFICER must be assigned to a dormitory service unit',
      );
    }
  }

  if (normalizedScope.deptId) {
    const dept = await prisma.department.findUnique({
      where: { id: normalizedScope.deptId },
      select: { id: true, isActive: true },
    });
    if (!dept || !dept.isActive) {
      throw new AppError(404, 'DEPARTMENT_NOT_FOUND', 'Active department not found');
    }
  }

  if (normalizedScope.collegeId) {
    const college = await prisma.college.findUnique({
      where: { id: normalizedScope.collegeId },
      select: { id: true, isActive: true },
    });
    if (!college || !college.isActive) {
      throw new AppError(404, 'COLLEGE_NOT_FOUND', 'Active college not found');
    }
  }

  if (normalizedScope.entityId) {
    const entity = await prisma.clearanceEntity.findUnique({
      where: { id: normalizedScope.entityId },
      select: { id: true, isActive: true },
    });
    if (!entity || !entity.isActive) {
      throw new AppError(404, 'ENTITY_NOT_FOUND', 'Active clearance entity not found');
    }

    // BR-12: Strictly 1 active validator per entity + no competing pending invitation
    const [activeValidator, pendingInvitation] = await Promise.all([
      prisma.user.findFirst({
        where: {
          entityId: normalizedScope.entityId,
          isActive: true,
          id: { not: target.id },
        },
        select: { id: true },
      }),
      prisma.invitation.findFirst({
        where: {
          entityId: normalizedScope.entityId,
          status: 'PENDING',
          expiresAt: { gt: new Date() },
        },
        select: { id: true },
      }),
    ]);

    if (activeValidator) {
      throw new AppError(
        409,
        'ENTITY_ALREADY_HAS_VALIDATOR',
        'This entity already has an active validator assigned (BR-12)',
      );
    }
    if (pendingInvitation) {
      throw new AppError(
        409,
        'ENTITY_PENDING_INVITATION',
        'This entity has an active pending validator invitation. Revoke it before reassigning.',
      );
    }
  }

  try {
    return await prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: { id: target.id },
        data: {
          serviceUnitId: normalizedScope.serviceUnitId,
          deptId: normalizedScope.deptId,
          collegeId: normalizedScope.collegeId,
          entityId: normalizedScope.entityId,
        },
        select: adminUserSelect,
      });

      await recordAudit(tx, {
        actorId: actor.id,
        actorRole: actor.role,
        action: 'USER_SCOPE_UPDATED',
        entityType: 'USER',
        entityId: target.id,
        oldValue: {
          serviceUnitId: target.serviceUnitId,
          deptId: target.deptId,
          collegeId: target.collegeId,
          entityId: target.entityId,
        },
        newValue: {
          serviceUnitId: updated.serviceUnitId,
          deptId: updated.deptId,
          collegeId: updated.collegeId,
          entityId: updated.entityId,
        },
        req,
      });

      return updated;
    }, DEFAULT_TX_OPTIONS);
  } catch (err) {
    if (isPrismaUniqueError(err)) {
      throw new AppError(
        409,
        'ENTITY_ALREADY_HAS_VALIDATOR',
        'This entity already has an active validator assigned (BR-12)',
      );
    }
    throw err;
  }
}
