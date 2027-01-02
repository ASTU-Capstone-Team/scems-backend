import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { requireRole } from '../../middleware/rbac.js';
import { validate } from '../../middleware/validate.js';
import {
  commitHoldsImportHandler,
  commitStudentsImportHandler,
  previewHoldsImportHandler,
  previewStudentsImportHandler,
} from './imports.controller.js';
import { commitImportBodySchema, handleSingleImportFileUpload } from './imports.validation.js';

export const adminImportsRouter = Router();

adminImportsRouter.use(requireAuth, requireRole('ADMIN'));

adminImportsRouter.post(
  '/students/preview',
  handleSingleImportFileUpload,
  previewStudentsImportHandler,
);
adminImportsRouter.post(
  '/students/commit',
  handleSingleImportFileUpload,
  validate({ body: commitImportBodySchema }),
  commitStudentsImportHandler,
);

adminImportsRouter.post('/holds/preview', handleSingleImportFileUpload, previewHoldsImportHandler);
adminImportsRouter.post(
  '/holds/commit',
  handleSingleImportFileUpload,
  validate({ body: commitImportBodySchema }),
  commitHoldsImportHandler,
);
