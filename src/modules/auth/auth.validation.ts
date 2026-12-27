import { z } from 'zod';

/**
 * Step 1 initial student registration. Official campus full name and Student ID
 * are submitted and verified against the ASTU portal in Step 2.
 */
export const registerStudentSchema = z.object({
  email: z.string().trim().email('Valid email address is required'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password cannot exceed 128 characters'),
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(150).optional(),
  phone: z.string().trim().max(30).optional(),
});

export type RegisterStudentInput = z.infer<typeof registerStudentSchema>;
