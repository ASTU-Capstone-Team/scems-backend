import { StudentCategory } from '@prisma/client';
import { z } from 'zod';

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

export type VerifyIdentityInput = z.infer<typeof verifyIdentitySchema>;
export type ConfirmStudentProfileInput = z.infer<typeof confirmStudentProfileSchema>;
