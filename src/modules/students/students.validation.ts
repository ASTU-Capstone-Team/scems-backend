import { AcademicStatus, RegistrationStatus, StudentCategory } from '@prisma/client';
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

export const verifyIdentitySchema = z.object({
  studentId: z.string().trim().min(3, 'Student ID is required').max(50),
  fullName: z.string().trim().min(2, 'Full name is required').max(150),
});

export const confirmStudentProfileSchema = z.object({
  collegeId: z.string().min(1, 'College is required'),
  deptId: z.string().min(1).nullable().optional(),
  yearLevel: z.number().int().min(1).max(10),
  category: z.nativeEnum(StudentCategory).optional(),
});

export const listAdminStudentsQuerySchema = paginationQuerySchema.extend({
  search: z.string().trim().max(150).optional(),
  collegeId: z.string().min(1).optional(),
  deptId: z.string().min(1).optional(),
  category: z.nativeEnum(StudentCategory).optional(),
  academicStatus: z.nativeEnum(AcademicStatus).optional(),
  profileOverrideFlag: optionalBooleanQuery,
  isDormResident: optionalBooleanQuery,
});

export const adminStudentIdParamsSchema = z.object({
  id: z.string().min(1),
});

export const updateAdminStudentSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Full name is required').max(150).optional(),
    collegeId: optionalIdField,
    deptId: optionalIdField,
    category: z.nativeEnum(StudentCategory).nullable().optional(),
    yearLevel: z.number().int().min(1).max(10).nullable().optional(),
    admissionYearStart: z.number().int().min(1990).max(2100).nullable().optional(),
    isDormResident: z.boolean().optional(),
    academicStatus: z.nativeEnum(AcademicStatus).optional(),
    registrationStatus: z.nativeEnum(RegistrationStatus).nullable().optional(),
    profileOverrideFlag: z.boolean().optional(),
  })
  .refine((value) => Object.values(value).some((field) => field !== undefined), {
    message: 'Provide at least one student field to update',
  });

export type VerifyIdentityInput = z.infer<typeof verifyIdentitySchema>;
export type ConfirmStudentProfileInput = z.infer<typeof confirmStudentProfileSchema>;
export type ListAdminStudentsQuery = z.infer<typeof listAdminStudentsQuerySchema>;
export type UpdateAdminStudentInput = z.infer<typeof updateAdminStudentSchema>;
