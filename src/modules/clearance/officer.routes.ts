import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { requireRole } from '../../middleware/rbac.js';
import { validate } from '../../middleware/validate.js';
import { officerQueueHandler } from './officer.controller.js';
import { officerQueueQuerySchema } from './officer.validation.js';

export const officerRouter = Router();

// Later tracks add their reviewer roles here and in scope.ts
officerRouter.get(
  '/queue',
  requireAuth,
  requireRole('SERVICE_OFFICER', 'DORMITORY_OFFICER'),
  validate({ query: officerQueueQuerySchema }),
  officerQueueHandler,
);
