import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { sensitiveActionRateLimiter } from '../../middleware/rateLimit.js';
import { validate } from '../../middleware/validate.js';
import { verifyIdentityHandler } from './students.controller.js';
import { verifyIdentitySchema } from './students.validation.js';

export const studentsRouter = Router();

studentsRouter.post(
  '/verify-identity',
  requireAuth,
  sensitiveActionRateLimiter,
  validate({ body: verifyIdentitySchema }),
  verifyIdentityHandler,
);
