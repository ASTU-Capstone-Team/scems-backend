import { ClearanceType, PrerequisiteType } from '@prisma/client';
import { z } from 'zod';
import { paginationQuerySchema } from '../../utils/pagination.js';

const booleanQuerySchema = z.preprocess((val) => {
  if (val === 'true' || val === true) return true;
  if (val === 'false' || val === false) return false;
  return val;
}, z.boolean());

export const templateIdParamsSchema = z.object({
  id: z.string().min(1, 'Template ID is required'),
});

export const listPrerequisiteTemplatesQuerySchema = paginationQuerySchema.extend({
  clearanceType: z.nativeEnum(ClearanceType).optional(),
  isActive: booleanQuerySchema.optional(),
});

export const createPrerequisiteTemplateSchema = z
  .object({
    clearanceType: z.nativeEnum(ClearanceType),
    title: z.string().trim().min(2, 'Title must be at least 2 characters').max(200),
    instructions: z.string().trim().max(2000).optional(),
    type: z.nativeEnum(PrerequisiteType),
    externalUrl: z.string().trim().url('External URL must be a valid URL').max(1000).optional(),
    isMandatory: z.boolean().default(true),
    sortOrder: z.coerce.number().int().min(0).max(10000).default(0),
  })
  .superRefine((data, ctx) => {
    if (data.type === PrerequisiteType.LINK && !data.externalUrl) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['externalUrl'],
        message: 'External URL is required when prerequisite type is LINK',
      });
    }
  });

export const updatePrerequisiteTemplateSchema = z
  .object({
    clearanceType: z.nativeEnum(ClearanceType).optional(),
    title: z.string().trim().min(2, 'Title must be at least 2 characters').max(200).optional(),
    instructions: z.string().trim().max(2000).nullable().optional(),
    type: z.nativeEnum(PrerequisiteType).optional(),
    externalUrl: z
      .string()
      .trim()
      .url('External URL must be a valid URL')
      .max(1000)
      .nullable()
      .optional(),
    isMandatory: z.boolean().optional(),
    sortOrder: z.coerce.number().int().min(0).max(10000).optional(),
    isActive: z.boolean().optional(),
  })
  .superRefine((data, ctx) => {
    if (Object.keys(data).length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'At least one field must be provided for update',
      });
    }
    if (data.type === PrerequisiteType.LINK && !data.externalUrl) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['externalUrl'],
        message: 'External URL is required when changing prerequisite type to LINK',
      });
    }
  });

export type ListPrerequisiteTemplatesQuery = z.infer<typeof listPrerequisiteTemplatesQuerySchema>;
export type CreatePrerequisiteTemplateInput = z.infer<typeof createPrerequisiteTemplateSchema>;
export type UpdatePrerequisiteTemplateInput = z.infer<typeof updatePrerequisiteTemplateSchema>;

export const requestIdParamsSchema = z.object({
  id: z.string().min(1, 'Clearance request ID is required'),
});

export const createAdhocPrerequisiteSchema = z
  .object({
    title: z.string().trim().min(2, 'Title must be at least 2 characters').max(200),
    instructions: z.string().trim().max(2000).optional(),
    type: z.nativeEnum(PrerequisiteType),
    externalUrl: z.string().trim().url('External URL must be a valid URL').max(1000).optional(),
    isMandatory: z.boolean().default(true),
  })
  .superRefine((data, ctx) => {
    if (data.type === PrerequisiteType.LINK && !data.externalUrl) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['externalUrl'],
        message: 'External URL is required when prerequisite type is LINK',
      });
    }
  });

export type CreateAdhocPrerequisiteInput = z.infer<typeof createAdhocPrerequisiteSchema>;

export const prerequisiteIdParamsSchema = z.object({
  id: z.string().min(1, 'Prerequisite ID is required'),
});

export const prerequisiteFileParamsSchema = z.object({
  id: z.string().min(1, 'Prerequisite ID is required'),
  submissionId: z.string().min(1, 'Submission ID is required'),
});

export const submitPrerequisiteSchema = z.object({
  studentNote: z.string().trim().max(2000).optional(),
});

export const reviewPrerequisiteSchema = z
  .object({
    action: z.enum(['APPROVE', 'REJECT']),
    reviewComment: z.string().trim().max(2000).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.action === 'REJECT' && (!data.reviewComment || data.reviewComment.length < 2)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['reviewComment'],
        message: 'A rejection reason (at least 2 characters) is required when rejecting a prerequisite',
      });
    }
  });

export type SubmitPrerequisiteInput = z.infer<typeof submitPrerequisiteSchema>;
export type ReviewPrerequisiteInput = z.infer<typeof reviewPrerequisiteSchema>;
