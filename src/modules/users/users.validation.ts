import { Role, VerificationStatus } from '@prisma/client';
import { z } from 'zod';
import { paginationQuerySchema } from '../../utils/pagination.js';

const optionalBooleanQuery = z.preprocess((val) => {
  if (typeof val === 'string') {
    const normalized = val.trim().toLowerCase();
    if (normalized === 'true') return true;
    if (normalized === 'false') return false;
    if (normalized === '') return undefined;
  }
  return val;
}, z.boolean().optional());

const optionalIdField = z.preprocess((val) => {
  if (typeof val === 'string' && val.trim() === '') return null;
  return val;
}, z.string().min(1).nullable().optional());

export const listAdminUsersQuerySchema = paginationQuerySchema.extend({
  search: z.string().trim().max(150).optional(),
  role: z.nativeEnum(Role).optional(),
  isActive: optionalBooleanQuery,
  verificationStatus: z.nativeEnum(VerificationStatus).optional(),
});

export const adminUserIdParamsSchema = z.object({
  id: z.string().min(1),
});

export const updateAdminUserStatusSchema = z.object({
  isActive: z.boolean(),
});

export const updateAdminUserScopeSchema = z.object({
  serviceUnitId: optionalIdField,
  deptId: optionalIdField,
  collegeId: optionalIdField,
  entityId: optionalIdField,
});

export type ListAdminUsersQuery = z.infer<typeof listAdminUsersQuerySchema>;
export type UpdateAdminUserStatusInput = z.infer<typeof updateAdminUserStatusSchema>;
export type UpdateAdminUserScopeInput = z.infer<typeof updateAdminUserScopeSchema>;
