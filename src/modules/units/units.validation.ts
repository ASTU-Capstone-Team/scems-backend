import { ClearanceType, StudentCategory } from '@prisma/client';
import { z } from 'zod';
import { paginationQuerySchema } from '../../utils/pagination.js';

const booleanQuerySchema = z.preprocess((val) => {
  if (val === 'true' || val === true) return true;
  if (val === 'false' || val === false) return false;
  return val;
}, z.boolean());

const aliasesSchema = z
  .array(z.string().trim().min(1, 'Alias cannot be empty').max(120))
  .max(30, 'Too many aliases')
  .default([]);

export const idParamsSchema = z.object({
  id: z.string().min(1, 'ID is required'),
});

// -----------------------------------------------------------------------------
// Colleges
// -----------------------------------------------------------------------------

export const listCollegesQuerySchema = paginationQuerySchema.extend({
  search: z.string().trim().max(120).optional(),
  includeInactive: booleanQuerySchema.optional().default(false),
  isDivision: booleanQuerySchema.optional(),
});

export const createCollegeSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2, 'Code must be at least 2 characters')
    .max(20, 'Code cannot exceed 20 characters'),
  name: z
    .string()
    .trim()
    .min(2, 'Name must be at least 2 characters')
    .max(150, 'Name cannot exceed 150 characters'),
  programDurationYears: z.coerce.number().int().min(1).max(10).default(4),
  aliases: aliasesSchema.optional().default([]),
  isDivision: z.boolean().optional().default(false),
});

export const updateCollegeSchema = z
  .object({
    code: z.string().trim().min(2).max(20).optional(),
    name: z.string().trim().min(2).max(150).optional(),
    programDurationYears: z.coerce.number().int().min(1).max(10).optional(),
    aliases: aliasesSchema.optional(),
    isDivision: z.boolean().optional(),
    isActive: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });

// -----------------------------------------------------------------------------
// Departments
// -----------------------------------------------------------------------------

export const listDepartmentsQuerySchema = paginationQuerySchema.extend({
  collegeId: z.string().min(1).optional(),
  search: z.string().trim().max(120).optional(),
  includeInactive: booleanQuerySchema.optional().default(false),
});

export const createDepartmentSchema = z.object({
  collegeId: z.string().min(1, 'College is required'),
  code: z
    .string()
    .trim()
    .min(2, 'Code must be at least 2 characters')
    .max(20, 'Code cannot exceed 20 characters'),
  name: z
    .string()
    .trim()
    .min(2, 'Name must be at least 2 characters')
    .max(150, 'Name cannot exceed 150 characters'),
  programDurationYears: z.coerce.number().int().min(1).max(10).nullable().optional(),
  aliases: aliasesSchema.optional().default([]),
});

export const updateDepartmentSchema = z
  .object({
    collegeId: z.string().min(1).optional(),
    code: z.string().trim().min(2).max(20).optional(),
    name: z.string().trim().min(2).max(150).optional(),
    programDurationYears: z.coerce.number().int().min(1).max(10).nullable().optional(),
    aliases: aliasesSchema.optional(),
    isActive: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });

// -----------------------------------------------------------------------------
// Service Units
// -----------------------------------------------------------------------------

export const listServiceUnitsQuerySchema = paginationQuerySchema.extend({
  search: z.string().trim().max(120).optional(),
  includeInactive: booleanQuerySchema.optional().default(false),
  isDormitory: booleanQuerySchema.optional(),
});

export const createServiceUnitSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2, 'Code must be at least 2 characters')
    .max(30, 'Code cannot exceed 30 characters'),
  name: z
    .string()
    .trim()
    .min(2, 'Name must be at least 2 characters')
    .max(120, 'Name cannot exceed 120 characters'),
  description: z.string().trim().max(500).nullable().optional(),
  isDormitory: z.boolean().optional().default(false),
  displayOrder: z.coerce.number().int().min(0).max(1000).optional().default(0),
});

export const updateServiceUnitSchema = z
  .object({
    code: z.string().trim().min(2).max(30).optional(),
    name: z.string().trim().min(2).max(120).optional(),
    description: z.string().trim().max(500).nullable().optional(),
    isDormitory: z.boolean().optional(),
    displayOrder: z.coerce.number().int().min(0).max(1000).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });

// -----------------------------------------------------------------------------
// Routing Rules (BR-06)
// -----------------------------------------------------------------------------

export const listRoutingRulesQuerySchema = z.object({
  studentCategory: z.nativeEnum(StudentCategory).optional(),
  isDormResident: booleanQuerySchema.optional(),
  clearanceType: z.nativeEnum(ClearanceType).optional(),
  serviceUnitId: z.string().min(1).optional(),
});

export const upsertRoutingRuleSchema = z.object({
  studentCategory: z.nativeEnum(StudentCategory),
  isDormResident: z.boolean(),
  clearanceType: z.nativeEnum(ClearanceType),
  serviceUnitId: z.string().min(1, 'Service unit is required'),
  isRequired: z.boolean().default(true),
});

export const bulkUpsertRoutingRulesSchema = z.object({
  rules: z.array(upsertRoutingRuleSchema).min(1).max(200),
});

export const updateRoutingRuleSchema = z.object({
  isRequired: z.boolean(),
});

// -----------------------------------------------------------------------------
// Predefined Rejection Reasons
// -----------------------------------------------------------------------------

export const listRejectionReasonsQuerySchema = z.object({
  serviceUnitId: z.string().min(1).optional(),
  includeInactive: booleanQuerySchema.optional().default(false),
  globalOnly: booleanQuerySchema.optional().default(false),
});

export const createRejectionReasonSchema = z.object({
  serviceUnitId: z.string().min(1).nullable().optional(),
  label: z
    .string()
    .trim()
    .min(2, 'Reason label must be at least 2 characters')
    .max(200, 'Reason label cannot exceed 200 characters'),
  requiresNote: z.boolean().optional().default(false),
  sortOrder: z.coerce.number().int().min(0).max(1000).optional().default(0),
});

export const updateRejectionReasonSchema = z
  .object({
    label: z.string().trim().min(2).max(200).optional(),
    requiresNote: z.boolean().optional(),
    sortOrder: z.coerce.number().int().min(0).max(1000).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });

export type ListCollegesQuery = z.infer<typeof listCollegesQuerySchema>;
export type CreateCollegeInput = z.infer<typeof createCollegeSchema>;
export type UpdateCollegeInput = z.infer<typeof updateCollegeSchema>;

export type ListDepartmentsQuery = z.infer<typeof listDepartmentsQuerySchema>;
export type CreateDepartmentInput = z.infer<typeof createDepartmentSchema>;
export type UpdateDepartmentInput = z.infer<typeof updateDepartmentSchema>;

export type ListServiceUnitsQuery = z.infer<typeof listServiceUnitsQuerySchema>;
export type CreateServiceUnitInput = z.infer<typeof createServiceUnitSchema>;
export type UpdateServiceUnitInput = z.infer<typeof updateServiceUnitSchema>;

export type ListRoutingRulesQuery = z.infer<typeof listRoutingRulesQuerySchema>;
export type UpsertRoutingRuleInput = z.infer<typeof upsertRoutingRuleSchema>;
export type BulkUpsertRoutingRulesInput = z.infer<typeof bulkUpsertRoutingRulesSchema>;
export type UpdateRoutingRuleInput = z.infer<typeof updateRoutingRuleSchema>;

export type ListRejectionReasonsQuery = z.infer<typeof listRejectionReasonsQuerySchema>;
export type CreateRejectionReasonInput = z.infer<typeof createRejectionReasonSchema>;
export type UpdateRejectionReasonInput = z.infer<typeof updateRejectionReasonSchema>;
