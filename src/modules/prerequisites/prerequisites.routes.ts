import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { requireRole } from '../../middleware/rbac.js';
import { validate } from '../../middleware/validate.js';
import {
  createPrerequisiteTemplateHandler,
  deactivatePrerequisiteTemplateHandler,
  listPrerequisiteTemplatesHandler,
  updatePrerequisiteTemplateHandler,
} from './prerequisites.controller.js';
import {
  createPrerequisiteTemplateSchema,
  listPrerequisiteTemplatesQuerySchema,
  templateIdParamsSchema,
  updatePrerequisiteTemplateSchema,
} from './prerequisites.validation.js';

export const prerequisiteTemplatesRouter = Router();

prerequisiteTemplatesRouter.use(requireAuth, requireRole('REGISTRAR'));

prerequisiteTemplatesRouter.get(
  '/',
  validate({ query: listPrerequisiteTemplatesQuerySchema }),
  listPrerequisiteTemplatesHandler,
);

prerequisiteTemplatesRouter.post(
  '/',
  validate({ body: createPrerequisiteTemplateSchema }),
  createPrerequisiteTemplateHandler,
);

prerequisiteTemplatesRouter.patch(
  '/:id',
  validate({ params: templateIdParamsSchema, body: updatePrerequisiteTemplateSchema }),
  updatePrerequisiteTemplateHandler,
);

prerequisiteTemplatesRouter.delete(
  '/:id',
  validate({ params: templateIdParamsSchema }),
  deactivatePrerequisiteTemplateHandler,
);
