import { z } from 'zod';

export const verifyIdentitySchema = z.object({
  studentId: z.string().trim().min(3, 'Student ID is required').max(50),
  fullName: z.string().trim().min(2, 'Full name is required').max(150),
});

export type VerifyIdentityInput = z.infer<typeof verifyIdentitySchema>;
