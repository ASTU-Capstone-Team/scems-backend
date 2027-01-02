import type { Prisma } from '@prisma/client';
import type { Request } from 'express';
import { prisma } from '../../config/db.js';
import { AppError } from '../../middleware/errorHandler.js';
import type { AuthenticatedUser } from '../../types/express.js';
import { buildPaginationMeta, resolvePagination } from '../../utils/pagination.js';
import { isPrismaNotFoundError, isPrismaUniqueError } from '../../utils/prismaErrors.js';
import { recordAudit } from '../audit/audit.service.js';
import {
  assertCanManageRejectionReason,
  normalizeAliases,
  resolveCreateRejectionReasonScope,
} from './units.policy.js';
import type {
  BulkUpsertRoutingRulesInput,
  CreateCollegeInput,
  CreateDepartmentInput,
  CreateRejectionReasonInput,
  CreateServiceUnitInput,
  ListCollegesQuery,
  ListDepartmentsQuery,
  ListRejectionReasonsQuery,
  ListRoutingRulesQuery,
  ListServiceUnitsQuery,
  UpdateCollegeInput,
  UpdateDepartmentInput,
  UpdateRejectionReasonInput,
  UpdateRoutingRuleInput,
  UpdateServiceUnitInput,
  UpsertRoutingRuleInput,
} from './units.validation.js';

// =============================================================================
// COLLEGES & DIVISIONS
// =============================================================================

export async function listColleges(query: ListCollegesQuery) {
  const { page, pageSize, skip, take } = resolvePagination(query.page, query.pageSize);
  const where: Prisma.CollegeWhereInput = {
    ...(query.includeInactive ? {} : { isActive: true }),
    ...(query.isDivision !== undefined ? { isDivision: query.isDivision } : {}),
    ...(query.search
      ? {
          OR: [
            { name: { contains: query.search, mode: 'insensitive' } },
            { code: { contains: query.search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.college.findMany({
      where,
      skip,
      take,
      orderBy: [{ isDivision: 'asc' }, { name: 'asc' }],
      include: {
        _count: { select: { departments: true } },
      },
    }),
    prisma.college.count({ where }),
  ]);

  return { items, meta: buildPaginationMeta(page, pageSize, total) };
}

export async function createCollege(input: CreateCollegeInput, req: Request) {
  const aliases = normalizeAliases(input.aliases ?? []);

  try {
    return await prisma.$transaction(async (tx) => {
      const created = await tx.college.create({
        data: {
          code: input.code.toUpperCase(),
          name: input.name,
          programDurationYears: input.programDurationYears,
          aliases,
          isDivision: input.isDivision ?? false,
        },
        include: {
          _count: { select: { departments: true } },
        },
      });

      await recordAudit(tx, {
        req,
        action: 'COLLEGE_CREATED',
        entityType: 'College',
        entityId: created.id,
        newValue: {
          code: created.code,
          name: created.name,
          programDurationYears: created.programDurationYears,
          aliases: created.aliases,
          isDivision: created.isDivision,
        },
      });

      return created;
    });
  } catch (error) {
    if (isPrismaUniqueError(error)) {
      throw new AppError(
        409,
        'COLLEGE_CONFLICT',
        'A college with this code or name already exists',
      );
    }
    throw error;
  }
}

export async function updateCollege(id: string, input: UpdateCollegeInput, req: Request) {
  const existing = await prisma.college.findUnique({ where: { id } });
  if (!existing) {
    throw new AppError(404, 'COLLEGE_NOT_FOUND', 'College not found');
  }

  const aliases = input.aliases !== undefined ? normalizeAliases(input.aliases) : undefined;

  try {
    return await prisma.$transaction(async (tx) => {
      const updated = await tx.college.update({
        where: { id },
        data: {
          ...(input.code !== undefined ? { code: input.code.toUpperCase() } : {}),
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.programDurationYears !== undefined
            ? { programDurationYears: input.programDurationYears }
            : {}),
          ...(aliases !== undefined ? { aliases } : {}),
          ...(input.isDivision !== undefined ? { isDivision: input.isDivision } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        },
        include: {
          _count: { select: { departments: true } },
        },
      });

      await recordAudit(tx, {
        req,
        action: 'COLLEGE_UPDATED',
        entityType: 'College',
        entityId: id,
        oldValue: {
          code: existing.code,
          name: existing.name,
          programDurationYears: existing.programDurationYears,
          aliases: existing.aliases,
          isDivision: existing.isDivision,
          isActive: existing.isActive,
        },
        newValue: {
          code: updated.code,
          name: updated.name,
          programDurationYears: updated.programDurationYears,
          aliases: updated.aliases,
          isDivision: updated.isDivision,
          isActive: updated.isActive,
        },
      });

      return updated;
    });
  } catch (error) {
    if (isPrismaUniqueError(error)) {
      throw new AppError(
        409,
        'COLLEGE_CONFLICT',
        'A college with this code or name already exists',
      );
    }
    throw error;
  }
}

export async function deactivateCollege(id: string, req: Request) {
  const existing = await prisma.college.findUnique({ where: { id } });
  if (!existing) {
    throw new AppError(404, 'COLLEGE_NOT_FOUND', 'College not found');
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.college.update({
      where: { id },
      data: { isActive: false },
    });

    await recordAudit(tx, {
      req,
      action: 'COLLEGE_DEACTIVATED',
      entityType: 'College',
      entityId: id,
      oldValue: { isActive: existing.isActive },
      newValue: { isActive: false },
    });

    return updated;
  });
}

// =============================================================================
// DEPARTMENTS
// =============================================================================

export async function listDepartments(query: ListDepartmentsQuery) {
  const { page, pageSize, skip, take } = resolvePagination(query.page, query.pageSize);
  const where: Prisma.DepartmentWhereInput = {
    ...(query.includeInactive ? {} : { isActive: true }),
    ...(query.collegeId ? { collegeId: query.collegeId } : {}),
    ...(query.search
      ? {
          OR: [
            { name: { contains: query.search, mode: 'insensitive' } },
            { code: { contains: query.search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.department.findMany({
      where,
      skip,
      take,
      orderBy: [{ college: { name: 'asc' } }, { name: 'asc' }],
      include: {
        college: { select: { id: true, code: true, name: true, programDurationYears: true } },
      },
    }),
    prisma.department.count({ where }),
  ]);

  return { items, meta: buildPaginationMeta(page, pageSize, total) };
}

export async function createDepartment(input: CreateDepartmentInput, req: Request) {
  const college = await prisma.college.findUnique({
    where: { id: input.collegeId },
    select: { id: true },
  });
  if (!college) {
    throw new AppError(404, 'COLLEGE_NOT_FOUND', 'Parent college not found');
  }

  const aliases = normalizeAliases(input.aliases ?? []);

  try {
    return await prisma.$transaction(async (tx) => {
      const created = await tx.department.create({
        data: {
          collegeId: input.collegeId,
          code: input.code.toUpperCase(),
          name: input.name,
          programDurationYears: input.programDurationYears ?? null,
          aliases,
        },
        include: {
          college: { select: { id: true, code: true, name: true, programDurationYears: true } },
        },
      });

      await recordAudit(tx, {
        req,
        action: 'DEPARTMENT_CREATED',
        entityType: 'Department',
        entityId: created.id,
        newValue: {
          collegeId: created.collegeId,
          code: created.code,
          name: created.name,
          programDurationYears: created.programDurationYears,
          aliases: created.aliases,
        },
      });

      return created;
    });
  } catch (error) {
    if (isPrismaUniqueError(error)) {
      throw new AppError(
        409,
        'DEPARTMENT_CONFLICT',
        'A department with this code already exists in the selected college',
      );
    }
    throw error;
  }
}

export async function updateDepartment(id: string, input: UpdateDepartmentInput, req: Request) {
  const existing = await prisma.department.findUnique({ where: { id } });
  if (!existing) {
    throw new AppError(404, 'DEPARTMENT_NOT_FOUND', 'Department not found');
  }

  if (input.collegeId && input.collegeId !== existing.collegeId) {
    const college = await prisma.college.findUnique({
      where: { id: input.collegeId },
      select: { id: true },
    });
    if (!college) {
      throw new AppError(404, 'COLLEGE_NOT_FOUND', 'Target parent college not found');
    }
  }

  const aliases = input.aliases !== undefined ? normalizeAliases(input.aliases) : undefined;

  try {
    return await prisma.$transaction(async (tx) => {
      const updated = await tx.department.update({
        where: { id },
        data: {
          ...(input.collegeId !== undefined ? { collegeId: input.collegeId } : {}),
          ...(input.code !== undefined ? { code: input.code.toUpperCase() } : {}),
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.programDurationYears !== undefined
            ? { programDurationYears: input.programDurationYears }
            : {}),
          ...(aliases !== undefined ? { aliases } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        },
        include: {
          college: { select: { id: true, code: true, name: true, programDurationYears: true } },
        },
      });

      await recordAudit(tx, {
        req,
        action: 'DEPARTMENT_UPDATED',
        entityType: 'Department',
        entityId: id,
        oldValue: {
          collegeId: existing.collegeId,
          code: existing.code,
          name: existing.name,
          programDurationYears: existing.programDurationYears,
          aliases: existing.aliases,
          isActive: existing.isActive,
        },
        newValue: {
          collegeId: updated.collegeId,
          code: updated.code,
          name: updated.name,
          programDurationYears: updated.programDurationYears,
          aliases: updated.aliases,
          isActive: updated.isActive,
        },
      });

      return updated;
    });
  } catch (error) {
    if (isPrismaUniqueError(error)) {
      throw new AppError(
        409,
        'DEPARTMENT_CONFLICT',
        'A department with this code already exists in the selected college',
      );
    }
    throw error;
  }
}

export async function deactivateDepartment(id: string, req: Request) {
  const existing = await prisma.department.findUnique({ where: { id } });
  if (!existing) {
    throw new AppError(404, 'DEPARTMENT_NOT_FOUND', 'Department not found');
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.department.update({
      where: { id },
      data: { isActive: false },
    });

    await recordAudit(tx, {
      req,
      action: 'DEPARTMENT_DEACTIVATED',
      entityType: 'Department',
      entityId: id,
      oldValue: { isActive: existing.isActive },
      newValue: { isActive: false },
    });

    return updated;
  });
}

// =============================================================================
// SERVICE UNITS
// =============================================================================

export async function listServiceUnits(query: ListServiceUnitsQuery) {
  const { page, pageSize, skip, take } = resolvePagination(query.page, query.pageSize);
  const where: Prisma.ServiceUnitWhereInput = {
    ...(query.includeInactive ? {} : { isActive: true }),
    ...(query.isDormitory !== undefined ? { isDormitory: query.isDormitory } : {}),
    ...(query.search
      ? {
          OR: [
            { name: { contains: query.search, mode: 'insensitive' } },
            { code: { contains: query.search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.serviceUnit.findMany({
      where,
      skip,
      take,
      orderBy: [{ displayOrder: 'asc' }, { name: 'asc' }],
    }),
    prisma.serviceUnit.count({ where }),
  ]);

  return { items, meta: buildPaginationMeta(page, pageSize, total) };
}

export async function createServiceUnit(input: CreateServiceUnitInput, req: Request) {
  try {
    return await prisma.$transaction(async (tx) => {
      const created = await tx.serviceUnit.create({
        data: {
          code: input.code.toUpperCase(),
          name: input.name,
          description: input.description ?? null,
          isDormitory: input.isDormitory ?? false,
          displayOrder: input.displayOrder ?? 0,
        },
      });

      await recordAudit(tx, {
        req,
        action: 'SERVICE_UNIT_CREATED',
        entityType: 'ServiceUnit',
        entityId: created.id,
        newValue: {
          code: created.code,
          name: created.name,
          isDormitory: created.isDormitory,
          displayOrder: created.displayOrder,
        },
      });

      return created;
    });
  } catch (error) {
    if (isPrismaUniqueError(error)) {
      throw new AppError(
        409,
        'SERVICE_UNIT_CONFLICT',
        'A service unit with this code already exists',
      );
    }
    throw error;
  }
}

export async function updateServiceUnit(id: string, input: UpdateServiceUnitInput, req: Request) {
  const existing = await prisma.serviceUnit.findUnique({ where: { id } });
  if (!existing) {
    throw new AppError(404, 'SERVICE_UNIT_NOT_FOUND', 'Service unit not found');
  }

  try {
    return await prisma.$transaction(async (tx) => {
      const updated = await tx.serviceUnit.update({
        where: { id },
        data: {
          ...(input.code !== undefined ? { code: input.code.toUpperCase() } : {}),
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.description !== undefined ? { description: input.description } : {}),
          ...(input.isDormitory !== undefined ? { isDormitory: input.isDormitory } : {}),
          ...(input.displayOrder !== undefined ? { displayOrder: input.displayOrder } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        },
      });

      await recordAudit(tx, {
        req,
        action: 'SERVICE_UNIT_UPDATED',
        entityType: 'ServiceUnit',
        entityId: id,
        oldValue: {
          code: existing.code,
          name: existing.name,
          description: existing.description,
          isDormitory: existing.isDormitory,
          displayOrder: existing.displayOrder,
          isActive: existing.isActive,
        },
        newValue: {
          code: updated.code,
          name: updated.name,
          description: updated.description,
          isDormitory: updated.isDormitory,
          displayOrder: updated.displayOrder,
          isActive: updated.isActive,
        },
      });

      return updated;
    });
  } catch (error) {
    if (isPrismaUniqueError(error)) {
      throw new AppError(
        409,
        'SERVICE_UNIT_CONFLICT',
        'A service unit with this code already exists',
      );
    }
    throw error;
  }
}

export async function deactivateServiceUnit(id: string, req: Request) {
  const existing = await prisma.serviceUnit.findUnique({ where: { id } });
  if (!existing) {
    throw new AppError(404, 'SERVICE_UNIT_NOT_FOUND', 'Service unit not found');
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.serviceUnit.update({
      where: { id },
      data: { isActive: false },
    });

    await recordAudit(tx, {
      req,
      action: 'SERVICE_UNIT_DEACTIVATED',
      entityType: 'ServiceUnit',
      entityId: id,
      oldValue: { isActive: existing.isActive },
      newValue: { isActive: false },
    });

    return updated;
  });
}

// =============================================================================
// ROUTING RULES (BR-06)
// =============================================================================

export async function listRoutingRules(query: ListRoutingRulesQuery) {
  const where: Prisma.RoutingRuleWhereInput = {
    ...(query.studentCategory ? { studentCategory: query.studentCategory } : {}),
    ...(query.isDormResident !== undefined ? { isDormResident: query.isDormResident } : {}),
    ...(query.clearanceType ? { clearanceType: query.clearanceType } : {}),
    ...(query.serviceUnitId ? { serviceUnitId: query.serviceUnitId } : {}),
  };

  return prisma.routingRule.findMany({
    where,
    orderBy: [
      { studentCategory: 'asc' },
      { isDormResident: 'desc' },
      { clearanceType: 'asc' },
      { serviceUnit: { displayOrder: 'asc' } },
    ],
    include: {
      serviceUnit: {
        select: {
          id: true,
          code: true,
          name: true,
          isDormitory: true,
          isActive: true,
          displayOrder: true,
        },
      },
    },
  });
}

export async function upsertRoutingRule(input: UpsertRoutingRuleInput, req: Request) {
  const unit = await prisma.serviceUnit.findUnique({
    where: { id: input.serviceUnitId },
    select: { id: true },
  });
  if (!unit) {
    throw new AppError(404, 'SERVICE_UNIT_NOT_FOUND', 'Service unit not found');
  }

  return prisma.$transaction(async (tx) => {
    const existing = await tx.routingRule.findUnique({
      where: {
        studentCategory_isDormResident_clearanceType_serviceUnitId: {
          studentCategory: input.studentCategory,
          isDormResident: input.isDormResident,
          clearanceType: input.clearanceType,
          serviceUnitId: input.serviceUnitId,
        },
      },
    });

    const saved = await tx.routingRule.upsert({
      where: {
        studentCategory_isDormResident_clearanceType_serviceUnitId: {
          studentCategory: input.studentCategory,
          isDormResident: input.isDormResident,
          clearanceType: input.clearanceType,
          serviceUnitId: input.serviceUnitId,
        },
      },
      update: { isRequired: input.isRequired },
      create: {
        studentCategory: input.studentCategory,
        isDormResident: input.isDormResident,
        clearanceType: input.clearanceType,
        serviceUnitId: input.serviceUnitId,
        isRequired: input.isRequired,
      },
      include: {
        serviceUnit: {
          select: {
            id: true,
            code: true,
            name: true,
            isDormitory: true,
            isActive: true,
            displayOrder: true,
          },
        },
      },
    });

    await recordAudit(tx, {
      req,
      action: existing ? 'ROUTING_RULE_UPDATED' : 'ROUTING_RULE_CREATED',
      entityType: 'RoutingRule',
      entityId: saved.id,
      oldValue: existing ? { isRequired: existing.isRequired } : null,
      newValue: {
        studentCategory: saved.studentCategory,
        isDormResident: saved.isDormResident,
        clearanceType: saved.clearanceType,
        serviceUnitId: saved.serviceUnitId,
        isRequired: saved.isRequired,
      },
    });

    return saved;
  });
}

export async function bulkUpsertRoutingRules(input: BulkUpsertRoutingRulesInput, req: Request) {
  const unitIds = [...new Set(input.rules.map((r) => r.serviceUnitId))];
  const units = await prisma.serviceUnit.findMany({
    where: { id: { in: unitIds } },
    select: { id: true },
  });
  if (units.length !== unitIds.length) {
    throw new AppError(404, 'SERVICE_UNIT_NOT_FOUND', 'One or more service units do not exist');
  }

  return prisma.$transaction(async (tx) => {
    const results = [];
    for (const rule of input.rules) {
      const saved = await tx.routingRule.upsert({
        where: {
          studentCategory_isDormResident_clearanceType_serviceUnitId: {
            studentCategory: rule.studentCategory,
            isDormResident: rule.isDormResident,
            clearanceType: rule.clearanceType,
            serviceUnitId: rule.serviceUnitId,
          },
        },
        update: { isRequired: rule.isRequired },
        create: {
          studentCategory: rule.studentCategory,
          isDormResident: rule.isDormResident,
          clearanceType: rule.clearanceType,
          serviceUnitId: rule.serviceUnitId,
          isRequired: rule.isRequired,
        },
        include: {
          serviceUnit: {
            select: {
              id: true,
              code: true,
              name: true,
              isDormitory: true,
              isActive: true,
              displayOrder: true,
            },
          },
        },
      });
      results.push(saved);
    }

    await recordAudit(tx, {
      req,
      action: 'ROUTING_RULES_BULK_UPDATED',
      entityType: 'RoutingRule',
      entityId: 'bulk',
      newValue: { count: results.length },
    });

    return results;
  });
}

export async function updateRoutingRule(id: string, input: UpdateRoutingRuleInput, req: Request) {
  const existing = await prisma.routingRule.findUnique({ where: { id } });
  if (!existing) {
    throw new AppError(404, 'ROUTING_RULE_NOT_FOUND', 'Routing rule not found');
  }

  return prisma.$transaction(async (tx) => {
    const updated = await tx.routingRule.update({
      where: { id },
      data: { isRequired: input.isRequired },
      include: {
        serviceUnit: {
          select: {
            id: true,
            code: true,
            name: true,
            isDormitory: true,
            isActive: true,
            displayOrder: true,
          },
        },
      },
    });

    await recordAudit(tx, {
      req,
      action: 'ROUTING_RULE_UPDATED',
      entityType: 'RoutingRule',
      entityId: id,
      oldValue: { isRequired: existing.isRequired },
      newValue: { isRequired: updated.isRequired },
    });

    return updated;
  });
}

export async function deleteRoutingRule(id: string, req: Request) {
  const existing = await prisma.routingRule.findUnique({ where: { id } });
  if (!existing) {
    throw new AppError(404, 'ROUTING_RULE_NOT_FOUND', 'Routing rule not found');
  }

  try {
    return await prisma.$transaction(async (tx) => {
      await tx.routingRule.delete({ where: { id } });

      await recordAudit(tx, {
        req,
        action: 'ROUTING_RULE_DELETED',
        entityType: 'RoutingRule',
        entityId: id,
        oldValue: {
          studentCategory: existing.studentCategory,
          isDormResident: existing.isDormResident,
          clearanceType: existing.clearanceType,
          serviceUnitId: existing.serviceUnitId,
          isRequired: existing.isRequired,
        },
      });

      return { deleted: true, id };
    });
  } catch (error) {
    if (isPrismaNotFoundError(error)) {
      throw new AppError(404, 'ROUTING_RULE_NOT_FOUND', 'Routing rule not found');
    }
    throw error;
  }
}

// =============================================================================
// PREDEFINED REJECTION REASONS
// =============================================================================

export async function listRejectionReasons(
  actor: AuthenticatedUser,
  query: ListRejectionReasonsQuery,
) {
  const activeFilter = query.includeInactive ? {} : { isActive: true };
  let where: Prisma.PredefinedRejectionReasonWhereInput = { ...activeFilter };

  if (actor.role === 'ADMIN') {
    if (query.globalOnly) {
      where.serviceUnitId = null;
    } else if (query.serviceUnitId) {
      where.serviceUnitId = query.serviceUnitId;
    }
  } else {
    // SERVICE_OFFICER / DORMITORY_OFFICER: own unit + global reasons
    if (!actor.serviceUnitId) {
      throw new AppError(
        403,
        'SCOPE_NOT_ASSIGNED',
        'Your account is missing its required serviceUnitId assignment',
      );
    }

    where = {
      ...activeFilter,
      ...(query.globalOnly
        ? { serviceUnitId: null }
        : {
            OR: [{ serviceUnitId: null }, { serviceUnitId: actor.serviceUnitId }],
          }),
    };
  }

  return prisma.predefinedRejectionReason.findMany({
    where,
    orderBy: [{ sortOrder: 'asc' }, { label: 'asc' }],
    include: {
      serviceUnit: { select: { id: true, code: true, name: true } },
    },
  });
}

export async function createRejectionReason(
  actor: AuthenticatedUser,
  input: CreateRejectionReasonInput,
  req: Request,
) {
  const targetServiceUnitId = resolveCreateRejectionReasonScope(
    { role: actor.role, serviceUnitId: actor.serviceUnitId ?? null },
    input.serviceUnitId,
  );

  if (targetServiceUnitId) {
    const unit = await prisma.serviceUnit.findUnique({
      where: { id: targetServiceUnitId },
      select: { id: true },
    });
    if (!unit) {
      throw new AppError(404, 'SERVICE_UNIT_NOT_FOUND', 'Service unit not found');
    }
  }

  return prisma.$transaction(async (tx) => {
    const created = await tx.predefinedRejectionReason.create({
      data: {
        serviceUnitId: targetServiceUnitId,
        label: input.label,
        requiresNote: input.requiresNote ?? false,
        sortOrder: input.sortOrder ?? 0,
      },
      include: {
        serviceUnit: { select: { id: true, code: true, name: true } },
      },
    });

    await recordAudit(tx, {
      req,
      action: 'REJECTION_REASON_CREATED',
      entityType: 'PredefinedRejectionReason',
      entityId: created.id,
      newValue: {
        serviceUnitId: created.serviceUnitId,
        label: created.label,
        requiresNote: created.requiresNote,
        sortOrder: created.sortOrder,
      },
    });

    return created;
  });
}

export async function updateRejectionReason(
  actor: AuthenticatedUser,
  id: string,
  input: UpdateRejectionReasonInput,
  req: Request,
) {
  const existing = await prisma.predefinedRejectionReason.findUnique({ where: { id } });
  if (!existing) {
    throw new AppError(404, 'REJECTION_REASON_NOT_FOUND', 'Rejection reason not found');
  }

  assertCanManageRejectionReason(
    { role: actor.role, serviceUnitId: actor.serviceUnitId ?? null },
    existing.serviceUnitId,
  );

  return prisma.$transaction(async (tx) => {
    const updated = await tx.predefinedRejectionReason.update({
      where: { id },
      data: {
        ...(input.label !== undefined ? { label: input.label } : {}),
        ...(input.requiresNote !== undefined ? { requiresNote: input.requiresNote } : {}),
        ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
      include: {
        serviceUnit: { select: { id: true, code: true, name: true } },
      },
    });

    await recordAudit(tx, {
      req,
      action: 'REJECTION_REASON_UPDATED',
      entityType: 'PredefinedRejectionReason',
      entityId: id,
      oldValue: {
        label: existing.label,
        requiresNote: existing.requiresNote,
        sortOrder: existing.sortOrder,
        isActive: existing.isActive,
      },
      newValue: {
        label: updated.label,
        requiresNote: updated.requiresNote,
        sortOrder: updated.sortOrder,
        isActive: updated.isActive,
      },
    });

    return updated;
  });
}

export async function deactivateRejectionReason(
  actor: AuthenticatedUser,
  id: string,
  req: Request,
) {
  const existing = await prisma.predefinedRejectionReason.findUnique({ where: { id } });
  if (!existing) {
    throw new AppError(404, 'REJECTION_REASON_NOT_FOUND', 'Rejection reason not found');
  }

  assertCanManageRejectionReason(
    { role: actor.role, serviceUnitId: actor.serviceUnitId ?? null },
    existing.serviceUnitId,
  );

  return prisma.$transaction(async (tx) => {
    const updated = await tx.predefinedRejectionReason.update({
      where: { id },
      data: { isActive: false },
    });

    await recordAudit(tx, {
      req,
      action: 'REJECTION_REASON_DEACTIVATED',
      entityType: 'PredefinedRejectionReason',
      entityId: id,
      oldValue: { isActive: existing.isActive },
      newValue: { isActive: false },
    });

    return updated;
  });
}
