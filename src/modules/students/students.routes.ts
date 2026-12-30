import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { sensitiveActionRateLimiter } from '../../middleware/rateLimit.js';
import { requireRole, requireVerifiedStudent } from '../../middleware/rbac.js';
import { validate } from '../../middleware/validate.js';
import {
  confirmProfileHandler,
  listAcademicUnitsHandler,
  verificationStatusHandler,
  verifyIdentityHandler,
} from './students.controller.js';
import { confirmStudentProfileSchema, verifyIdentitySchema } from './students.validation.js';

export const studentsRouter = Router();

studentsRouter.post(
  '/verify-identity',
  requireAuth,
  requireRole('STUDENT'),
  sensitiveActionRateLimiter,
  validate({ body: verifyIdentitySchema }),
  verifyIdentityHandler,
);

studentsRouter.get(
  '/verification/status',
  requireAuth,
  requireRole('STUDENT'),
  verificationStatusHandler,
);

studentsRouter.get(
  '/academic-units',
  requireAuth,
  requireVerifiedStudent,
  listAcademicUnitsHandler,
);

studentsRouter.post(
  '/confirm-profile',
  requireAuth,
  requireVerifiedStudent,
  validate({ body: confirmStudentProfileSchema }),
  confirmProfileHandler,
);
