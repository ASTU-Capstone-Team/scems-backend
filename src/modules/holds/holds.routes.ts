import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { requireRole } from '../../middleware/rbac.js';
import { validate } from '../../middleware/validate.js';
import {
  createHoldHandler,
  listHoldsHandler,
  resolveHoldHandler,
  updateHoldHandler,
} from './holds.controller.js';
import {
  createHoldSchema,
  holdIdParamsSchema,
  listHoldsQuerySchema,
  resolveHoldSchema,
  updateHoldSchema,
} from './holds.validation.js';

export const holdsRouter = Router();

holdsRouter.use(requireAuth, requireRole('SERVICE_OFFICER', 'DORMITORY_OFFICER'));

holdsRouter.get('/', validate({ query: listHoldsQuerySchema }), listHoldsHandler);
holdsRouter.post('/', validate({ body: createHoldSchema }), createHoldHandler);
holdsRouter.patch(
  '/:id',
  validate({ params: holdIdParamsSchema, body: updateHoldSchema }),
  updateHoldHandler,
);
holdsRouter.patch(
  '/:id/resolve',
  validate({ params: holdIdParamsSchema, body: resolveHoldSchema }),
  resolveHoldHandler,
);
