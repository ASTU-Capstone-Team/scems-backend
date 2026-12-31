import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { requireRole, requireVerifiedStudent } from '../../middleware/rbac.js';
import { validate } from '../../middleware/validate.js';
import {
  createClearanceRequestHandler,
  getClearanceRequestHandler,
  listMyClearanceRequestsHandler,
  resubmitStepHandler,
} from './clearance.controller.js';
import {
  clearanceRequestIdParamsSchema,
  createClearanceRequestSchema,
  resubmitStepSchema,
} from './clearance.validation.js';
import { approveStepHandler, rejectStepHandler } from './officer.controller.js';
import { approveStepSchema, rejectStepSchema, stepIdParamsSchema } from './officer.validation.js';

export const clearanceRouter = Router();

clearanceRouter.use(requireAuth);

clearanceRouter.post(
  '/requests',
  requireVerifiedStudent,
  validate({ body: createClearanceRequestSchema }),
  createClearanceRequestHandler,
);

// Must stay above '/requests/:id'
clearanceRouter.get('/requests/me', requireVerifiedStudent, listMyClearanceRequestsHandler);

// Role and ownership checks live in the service (owner, Registrar, or own-unit officer)
clearanceRouter.get(
  '/requests/:id',
  validate({ params: clearanceRequestIdParamsSchema }),
  getClearanceRequestHandler,
);

clearanceRouter.post(
  '/steps/:stepId/resubmit',
  requireVerifiedStudent,
  validate({ params: stepIdParamsSchema, body: resubmitStepSchema }),
  resubmitStepHandler,
);

// Later tracks add their reviewer roles here and in scope.ts
const requireStepReviewer = requireRole('SERVICE_OFFICER', 'DORMITORY_OFFICER');

clearanceRouter.post(
  '/steps/:stepId/approve',
  requireStepReviewer,
  validate({ params: stepIdParamsSchema, body: approveStepSchema }),
  approveStepHandler,
);

clearanceRouter.post(
  '/steps/:stepId/reject',
  requireStepReviewer,
  validate({ params: stepIdParamsSchema, body: rejectStepSchema }),
  rejectStepHandler,
);
