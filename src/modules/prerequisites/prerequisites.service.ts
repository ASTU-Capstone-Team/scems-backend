import type { ClearanceType, Prisma } from '@prisma/client';
import type { Request } from 'express';
import { DEFAULT_TX_OPTIONS, prisma } from '../../config/db.js';
import { enqueueNotification } from '../../integrations/notifications/outbox.service.js';
import { AppError } from '../../middleware/errorHandler.js';
import type { AuthenticatedUser } from '../../types/express.js';
import { buildPaginationMeta, resolvePagination } from '../../utils/pagination.js';
import { recordAudit } from '../audit/audit.service.js';
import type {
  CreateAdhocPrerequisiteInput,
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

/**
 * Transaction hook called by `onEnterRegistrarStage` (Dev 3 / Dev 4) when a
 * clearance request enters `PENDING_REGISTRAR`. Idempotent per templateId.
 */
export async function attachPrerequisiteTemplates(
  tx: Prisma.TransactionClient,
  request: { id: string; clearanceType: ClearanceType },
) {
  const activeTemplates = await tx.prerequisiteTemplate.findMany({
    where: {
      clearanceType: request.clearanceType,
      isActive: true,
    },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
  });

  if (activeTemplates.length === 0) {
    return [];
  }

  const existing = await tx.requestPrerequisite.findMany({
    where: {
      requestId: request.id,
      templateId: { not: null },
    },
    select: { templateId: true },
  });
  const existingTemplateIds = new Set(existing.map((row) => row.templateId));

  const toCreate = activeTemplates.filter((tpl) => !existingTemplateIds.has(tpl.id));
  if (toCreate.length === 0) {
    return [];
  }

  await tx.requestPrerequisite.createMany({
    data: toCreate.map((tpl) => ({
      requestId: request.id,
      templateId: tpl.id,
      title: tpl.title,
      instructions: tpl.instructions,
      type: tpl.type,
      externalUrl: tpl.externalUrl,
      isMandatory: tpl.isMandatory,
      status: 'PENDING_STUDENT',
      createdById: tpl.createdById,
    })),
  });

  return tx.requestPrerequisite.findMany({
    where: { requestId: request.id },
    orderBy: { createdAt: 'asc' },
  });
}

const requestPrerequisiteSelect = {
  id: true,
  requestId: true,
  templateId: true,
  title: true,
  instructions: true,
  type: true,
  externalUrl: true,
  isMandatory: true,
  status: true,
  reviewComment: true,
  reviewedById: true,
  reviewedAt: true,
  createdById: true,
  createdAt: true,
  updatedAt: true,
  reviewedBy: {
    select: { id: true, name: true, email: true },
  },
  createdBy: {
    select: { id: true, name: true, email: true },
  },
  submissions: {
    select: {
      id: true,
      version: true,
      studentNote: true,
      originalFilename: true,
      mimeType: true,
      sizeBytes: true,
      submittedById: true,
      submittedAt: true,
    },
    orderBy: { version: 'desc' },
  },
} satisfies Prisma.RequestPrerequisiteSelect;

export async function listRequestPrerequisites(actor: AuthenticatedUser, requestId: string) {
  const request = await prisma.clearanceRequest.findUnique({
    where: { id: requestId },
    select: {
      id: true,
      student: {
        select: {
          userAccount: { select: { id: true } },
        },
      },
    },
  });

  if (!request) {
    throw new AppError(404, 'CLEARANCE_REQUEST_NOT_FOUND', 'Clearance request not found');
  }

  const isOwnerStudent = actor.role === 'STUDENT' && request.student.userAccount?.id === actor.id;
  const isRegistrarOrAdmin = actor.role === 'REGISTRAR' || actor.role === 'ADMIN';
  if (!isOwnerStudent && !isRegistrarOrAdmin) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have access to these prerequisites');
  }

  return prisma.requestPrerequisite.findMany({
    where: { requestId },
    select: requestPrerequisiteSelect,
    orderBy: { createdAt: 'asc' },
  });
}

export async function addAdhocPrerequisite(
  actor: AuthenticatedUser,
  requestId: string,
  input: CreateAdhocPrerequisiteInput,
  req: Request,
) {
  return prisma.$transaction(async (tx) => {
    const clearanceRequest = await tx.clearanceRequest.findUnique({
      where: { id: requestId },
      select: {
        id: true,
        overallStatus: true,
        clearanceType: true,
        student: {
          select: {
            fullName: true,
            userAccount: {
              select: { id: true, email: true },
            },
          },
        },
      },
    });

    if (!clearanceRequest) {
      throw new AppError(404, 'CLEARANCE_REQUEST_NOT_FOUND', 'Clearance request not found');
    }

    if (clearanceRequest.overallStatus !== 'PENDING_REGISTRAR') {
      throw new AppError(
        409,
        'INVALID_REQUEST_STATE',
        'Ad-hoc prerequisites can only be added while the request is in PENDING_REGISTRAR',
      );
    }

    const created = await tx.requestPrerequisite.create({
      data: {
        requestId,
        title: input.title,
        instructions: input.instructions ?? null,
        type: input.type,
        externalUrl: input.type === 'LINK' ? (input.externalUrl ?? null) : (input.externalUrl ?? null),
        isMandatory: input.isMandatory,
        status: 'PENDING_STUDENT',
        createdById: actor.id,
      },
      select: requestPrerequisiteSelect,
    });

    await recordAudit(tx, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'REQUEST_PREREQUISITE_ADDED',
      entityType: 'RequestPrerequisite',
      entityId: created.id,
      newValue: {
        requestId,
        title: created.title,
        type: created.type,
        isMandatory: created.isMandatory,
      },
      req,
    });

    if (clearanceRequest.student.userAccount) {
      await enqueueNotification(tx, {
        recipientUserId: clearanceRequest.student.userAccount.id,
        recipientEmail: clearanceRequest.student.userAccount.email,
        eventType: 'PREREQUISITE_ADDED',
        subject: `New Registrar Prerequisite: ${created.title}`,
        payload: {
          requestId,
          prerequisiteId: created.id,
          title: created.title,
          type: created.type,
          isMandatory: created.isMandatory,
          message: `The Registrar added a prerequisite item ("${created.title}") to your ${clearanceRequest.clearanceType} clearance request.`,
        },
      });
    }

    return created;
  }, DEFAULT_TX_OPTIONS);
}
