import type { ClearanceType, Prisma } from '@prisma/client';
import type { Request } from 'express';
import { DEFAULT_TX_OPTIONS, prisma } from '../../config/db.js';
import { AppError } from '../../middleware/errorHandler.js';
import type { AuthenticatedUser } from '../../types/express.js';
import { buildPaginationMeta, resolvePagination } from '../../utils/pagination.js';
import { recordAudit } from '../audit/audit.service.js';
import type {
  CreatePrerequisiteTemplateInput,
  ListPrerequisiteTemplatesQuery,
  UpdatePrerequisiteTemplateInput,
} from './prerequisites.validation.js';

const templateSelect = {
  id: true,
  clearanceType: true,
  title: true,
  instructions: true,
  type: true,
  externalUrl: true,
  isMandatory: true,
  sortOrder: true,
  isActive: true,
  createdById: true,
  createdAt: true,
  updatedAt: true,
  createdBy: {
    select: {
      id: true,
      name: true,
      email: true,
    },
  },
} satisfies Prisma.PrerequisiteTemplateSelect;

export async function listPrerequisiteTemplates(query: ListPrerequisiteTemplatesQuery) {
  const { page, pageSize, skip, take } = resolvePagination(query.page, query.pageSize);
  const where: Prisma.PrerequisiteTemplateWhereInput = {
    ...(query.clearanceType ? { clearanceType: query.clearanceType } : {}),
    ...(query.isActive !== undefined ? { isActive: query.isActive } : {}),
  };

  const [items, total] = await Promise.all([
    prisma.prerequisiteTemplate.findMany({
      where,
      select: templateSelect,
      orderBy: [{ clearanceType: 'asc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }],
      skip,
      take,
    }),
    prisma.prerequisiteTemplate.count({ where }),
  ]);

  return {
    items,
    meta: buildPaginationMeta(page, pageSize, total),
  };
}

export async function createPrerequisiteTemplate(
  actor: AuthenticatedUser,
  input: CreatePrerequisiteTemplateInput,
  req: Request,
) {
  return prisma.$transaction(async (tx) => {
    const created = await tx.prerequisiteTemplate.create({
      data: {
        clearanceType: input.clearanceType,
        title: input.title,
        instructions: input.instructions ?? null,
        type: input.type,
        externalUrl: input.type === 'LINK' ? (input.externalUrl ?? null) : (input.externalUrl ?? null),
        isMandatory: input.isMandatory,
        sortOrder: input.sortOrder,
        createdById: actor.id,
      },
      select: templateSelect,
    });

    await recordAudit(tx, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'PREREQUISITE_TEMPLATE_CREATED',
      entityType: 'PrerequisiteTemplate',
      entityId: created.id,
      newValue: {
        clearanceType: created.clearanceType,
        title: created.title,
        type: created.type,
        isMandatory: created.isMandatory,
      },
      req,
    });

    return created;
  }, DEFAULT_TX_OPTIONS);
}

export async function updatePrerequisiteTemplate(
  actor: AuthenticatedUser,
  id: string,
  input: UpdatePrerequisiteTemplateInput,
  req: Request,
) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.prerequisiteTemplate.findUnique({
      where: { id },
      select: templateSelect,
    });
    if (!existing) {
      throw new AppError(404, 'PREREQUISITE_TEMPLATE_NOT_FOUND', 'Prerequisite template not found');
    }

    const nextType = input.type ?? existing.type;
    const nextExternalUrl =
      input.externalUrl !== undefined ? input.externalUrl : existing.externalUrl;

    if (nextType === 'LINK' && !nextExternalUrl) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'External URL is required when prerequisite type is LINK',
      );
    }

    const updated = await tx.prerequisiteTemplate.update({
      where: { id },
      data: {
        ...(input.clearanceType !== undefined ? { clearanceType: input.clearanceType } : {}),
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.instructions !== undefined ? { instructions: input.instructions } : {}),
        ...(input.type !== undefined ? { type: input.type } : {}),
        ...(input.externalUrl !== undefined ? { externalUrl: input.externalUrl } : {}),
        ...(input.isMandatory !== undefined ? { isMandatory: input.isMandatory } : {}),
        ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
      select: templateSelect,
    });

    await recordAudit(tx, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'PREREQUISITE_TEMPLATE_UPDATED',
      entityType: 'PrerequisiteTemplate',
      entityId: updated.id,
      oldValue: {
        clearanceType: existing.clearanceType,
        title: existing.title,
        type: existing.type,
        isMandatory: existing.isMandatory,
        isActive: existing.isActive,
      },
      newValue: {
        clearanceType: updated.clearanceType,
        title: updated.title,
        type: updated.type,
        isMandatory: updated.isMandatory,
        isActive: updated.isActive,
      },
      req,
    });

    return updated;
  }, DEFAULT_TX_OPTIONS);
}

export async function deactivatePrerequisiteTemplate(
  actor: AuthenticatedUser,
  id: string,
  req: Request,
) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.prerequisiteTemplate.findUnique({
      where: { id },
      select: templateSelect,
    });
    if (!existing) {
      throw new AppError(404, 'PREREQUISITE_TEMPLATE_NOT_FOUND', 'Prerequisite template not found');
    }

    if (!existing.isActive) {
      return existing;
    }

    const deactivated = await tx.prerequisiteTemplate.update({
      where: { id },
      data: { isActive: false },
      select: templateSelect,
    });

    await recordAudit(tx, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'PREREQUISITE_TEMPLATE_DEACTIVATED',
      entityType: 'PrerequisiteTemplate',
      entityId: deactivated.id,
      oldValue: { isActive: true },
      newValue: { isActive: false },
      req,
    });

    return deactivated;
  }, DEFAULT_TX_OPTIONS);
}
