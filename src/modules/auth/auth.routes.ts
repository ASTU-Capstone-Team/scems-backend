import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { sensitiveActionRateLimiter } from '../../middleware/rateLimit.js';
import { validate } from '../../middleware/validate.js';
import { meHandler, registerStudentHandler } from './auth.controller.js';
import { registerStudentSchema } from './auth.validation.js';

export const authRouter = Router();

authRouter.get('/me', requireAuth, meHandler);
authRouter.post(
  '/register-student',
  sensitiveActionRateLimiter,
  validate({ body: registerStudentSchema }),
  registerStudentHandler,
);
