import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { requireVerifiedStudent } from '../../middleware/rbac.js';
import { validate } from '../../middleware/validate.js';
import {
  createClearanceRequestHandler,
  getClearanceRequestHandler,
  listMyClearanceRequestsHandler,
} from './clearance.controller.js';
import {
  clearanceRequestIdParamsSchema,
  createClearanceRequestSchema,
} from './clearance.validation.js';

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
