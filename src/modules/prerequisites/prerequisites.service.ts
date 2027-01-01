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
