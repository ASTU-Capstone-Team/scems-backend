import { z } from 'zod';
import { paginationQuerySchema } from '../../utils/pagination.js';

const reason = z.string().trim().min(3, 'Describe the hold').max(500);
const amountEtb = z
  .number()
  .min(0, 'Amount cannot be negative')
  .max(99_999_999.99)
  .multipleOf(0.01, 'Use at most two decimal places');
const replacementItem = z.string().trim().min(1).max(200);

export const listHoldsQuerySchema = paginationQuerySchema.extend({
  status: z.enum(['OPEN', 'RESOLVED', 'ALL']).default('OPEN'),
  // Exact university Student ID, or a partial ID or name
  studentId: z.string().trim().min(1).max(50).optional(),
  search: z.string().trim().max(100).optional(),
});

export const createHoldSchema = z.object({
  studentId: z.string().trim().min(3, 'Student ID is required').max(50),
  reason,
  amountEtb: amountEtb.optional(),
  replacementItem: replacementItem.optional(),
});

export const updateHoldSchema = z
  .object({
    reason: reason.optional(),
    amountEtb: amountEtb.nullable().optional(),
    replacementItem: replacementItem.nullable().optional(),
  })
  .refine((value) => Object.values(value).some((field) => field !== undefined), {
    message: 'Provide at least one field to change',
  });

export const resolveHoldSchema = z
  .object({ resolutionNote: z.string().trim().max(500).optional() })
  .default({});

export const holdIdParamsSchema = z.object({ id: z.string().min(1).max(50) });

export type ListHoldsQuery = z.infer<typeof listHoldsQuerySchema>;
export type CreateHoldInput = z.infer<typeof createHoldSchema>;
export type UpdateHoldInput = z.infer<typeof updateHoldSchema>;
export type ResolveHoldInput = z.infer<typeof resolveHoldSchema>;
