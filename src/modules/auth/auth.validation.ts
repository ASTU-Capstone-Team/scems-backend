import { z } from 'zod';

export const registerStudentSchema = z.object({
  email: z.string().trim().email('Valid email address is required'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password cannot exceed 128 characters'),
  fullName: z.string().trim().min(2, 'Full name is required').max(150),
  studentId: z.string().trim().min(3, 'Student ID is required').max(50),
  phone: z.string().trim().max(30).optional(),
});

export type RegisterStudentInput = z.infer<typeof registerStudentSchema>;
