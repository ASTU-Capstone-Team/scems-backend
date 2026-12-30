import { InvitationStatus, Role } from '@prisma/client';
import { z } from 'zod';
import { paginationQuerySchema } from '../../utils/pagination.js';

export const createInvitationSchema = z.object({
  email: z.string().trim().email('Valid email address is required'),
  role: z.nativeEnum(Role),
  serviceUnitId: z.string().min(1).optional(),
  deptId: z.string().min(1).optional(),
  collegeId: z.string().min(1).optional(),
  entityId: z.string().min(1).optional(),
});

export const listInvitationsQuerySchema = paginationQuerySchema.extend({
  status: z.nativeEnum(InvitationStatus).optional(),
  role: z.nativeEnum(Role).optional(),
});

export const invitationIdParamsSchema = z.object({
  id: z.string().min(1),
});

export const invitationTokenParamsSchema = z.object({
  token: z.string().min(16, 'Invalid invitation token'),
});

export const acceptInvitationSchema = z.object({
  token: z.string().min(16, 'Invalid invitation token'),
  name: z.string().trim().min(2, 'Full name is required').max(150),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password cannot exceed 128 characters'),
  phone: z.string().trim().max(30).optional(),
  officeLocation: z.string().trim().max(120).optional(),
});

export const replaceInvitationSchema = z.object({
  email: z.string().trim().email('Valid email address is required'),
});

export type CreateInvitationInput = z.infer<typeof createInvitationSchema>;
export type ListInvitationsQuery = z.infer<typeof listInvitationsQuerySchema>;
export type AcceptInvitationInput = z.infer<typeof acceptInvitationSchema>;
export type ReplaceInvitationInput = z.infer<typeof replaceInvitationSchema>;
