import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { requireRole } from '../../middleware/rbac.js';
import { validate } from '../../middleware/validate.js';
import {
  getAdminScopeOptionsHandler,
  listAdminUsersHandler,
  updateAdminUserScopeHandler,
  updateAdminUserStatusHandler,
} from './users.controller.js';
import {
  adminUserIdParamsSchema,
  listAdminUsersQuerySchema,
  updateAdminUserScopeSchema,
  updateAdminUserStatusSchema,
} from './users.validation.js';

export const adminUsersRouter = Router();

adminUsersRouter.use(requireAuth, requireRole('ADMIN'));

adminUsersRouter.get('/', validate({ query: listAdminUsersQuerySchema }), listAdminUsersHandler);
adminUsersRouter.get('/scope-options', getAdminScopeOptionsHandler);
adminUsersRouter.patch(
  '/:id/status',
  validate({ params: adminUserIdParamsSchema, body: updateAdminUserStatusSchema }),
  updateAdminUserStatusHandler,
);
adminUsersRouter.patch(
  '/:id/scope',
  validate({ params: adminUserIdParamsSchema, body: updateAdminUserScopeSchema }),
  updateAdminUserScopeHandler,
);
