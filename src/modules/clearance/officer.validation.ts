import { ClearanceType, StudentCategory } from '@prisma/client';
import { z } from 'zod';
import { paginationQuerySchema } from '../../utils/pagination.js';

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((value) => value || undefined);

export const officerQueueQuerySchema = paginationQuerySchema.extend({
  status: z.enum(['OPEN', 'PENDING', 'REJECTED', 'APPROVED']).default('OPEN'),
  clearanceType: z.nativeEnum(ClearanceType).optional(),
  category: z.nativeEnum(StudentCategory).optional(),
  search: optionalText(100),
  submittedFrom: z.string().date().optional(),
  submittedTo: z.string().date().optional(),
});

export const stepIdParamsSchema = z.object({
  stepId: z.string().min(1).max(50),
});

export const approveStepSchema = z
  .object({
    proctorPaperVerified: z.boolean().default(false),
    note: optionalText(1000),
  })
  .default({});

export const rejectStepSchema = z.object({
  rejectionReasonId: z.string().min(1).max(50).optional(),
  comment: optionalText(1000),
});

export type OfficerQueueQuery = z.infer<typeof officerQueueQuerySchema>;
export type ApproveStepInput = z.infer<typeof approveStepSchema>;
export type RejectStepInput = z.infer<typeof rejectStepSchema>;
