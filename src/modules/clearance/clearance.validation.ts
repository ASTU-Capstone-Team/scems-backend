import { ClearanceType } from '@prisma/client';
import { z } from 'zod';

export const createClearanceRequestSchema = z.object({
  clearanceType: z.nativeEnum(ClearanceType),
  academicTerm: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{4}-S[12]$/, 'Academic term must look like 2026-2027-S1'),
  remarks: z
    .string()
    .trim()
    .max(1000, 'Remarks cannot exceed 1000 characters')
    .optional()
    .transform((value) => value || undefined),
});

export const clearanceRequestIdParamsSchema = z.object({
  id: z.string().min(1).max(50),
});

export const resubmitStepSchema = z
  .object({
    note: z
      .string()
      .trim()
      .max(1000, 'Note cannot exceed 1000 characters')
      .optional()
      .transform((value) => value || undefined),
  })
  .default({});

export type ResubmitStepInput = z.infer<typeof resubmitStepSchema>;
export type CreateClearanceRequestInput = z.infer<typeof createClearanceRequestSchema>;
