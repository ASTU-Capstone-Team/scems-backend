import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { requireRole } from '../../middleware/rbac.js';
import { validate } from '../../middleware/validate.js';
import {
  bulkUpsertRoutingRulesHandler,
  createCollegeHandler,
  createDepartmentHandler,
  createRejectionReasonHandler,
  createServiceUnitHandler,
  deactivateCollegeHandler,
  deactivateDepartmentHandler,
  deactivateRejectionReasonHandler,
  deactivateServiceUnitHandler,
  deleteRoutingRuleHandler,
  listCollegesHandler,
  listDepartmentsHandler,
  listRejectionReasonsHandler,
  listRoutingRulesHandler,
  listServiceUnitsHandler,
  updateCollegeHandler,
  updateDepartmentHandler,
  updateRejectionReasonHandler,
  updateRoutingRuleHandler,
  updateServiceUnitHandler,
  upsertRoutingRuleHandler,
} from './units.controller.js';
import {
  bulkUpsertRoutingRulesSchema,
  createCollegeSchema,
  createDepartmentSchema,
  createRejectionReasonSchema,
  createServiceUnitSchema,
  idParamsSchema,
  listCollegesQuerySchema,
  listDepartmentsQuerySchema,
  listRejectionReasonsQuerySchema,
  listRoutingRulesQuerySchema,
  listServiceUnitsQuerySchema,
  updateCollegeSchema,
  updateDepartmentSchema,
  updateRejectionReasonSchema,
  updateRoutingRuleSchema,
  updateServiceUnitSchema,
  upsertRoutingRuleSchema,
} from './units.validation.js';

/**
 * Admin Org Structure & Routing Rules Router (`/api/v1/admin/*`).
 * Strictly restricted to `ADMIN`.
 */
export const adminUnitsRouter = Router();

adminUnitsRouter.use(requireAuth, requireRole('ADMIN'));

// Colleges & Divisions
adminUnitsRouter.get(
  '/colleges',
  validate({ query: listCollegesQuerySchema }),
  listCollegesHandler,
);
adminUnitsRouter.post('/colleges', validate({ body: createCollegeSchema }), createCollegeHandler);
adminUnitsRouter.patch(
  '/colleges/:id',
  validate({ params: idParamsSchema, body: updateCollegeSchema }),
  updateCollegeHandler,
);
adminUnitsRouter.delete(
  '/colleges/:id',
  validate({ params: idParamsSchema }),
  deactivateCollegeHandler,
);

// Departments
adminUnitsRouter.get(
  '/departments',
  validate({ query: listDepartmentsQuerySchema }),
  listDepartmentsHandler,
);
adminUnitsRouter.post(
  '/departments',
  validate({ body: createDepartmentSchema }),
  createDepartmentHandler,
);
adminUnitsRouter.patch(
  '/departments/:id',
  validate({ params: idParamsSchema, body: updateDepartmentSchema }),
  updateDepartmentHandler,
);
adminUnitsRouter.delete(
  '/departments/:id',
  validate({ params: idParamsSchema }),
  deactivateDepartmentHandler,
);

// Service Units
adminUnitsRouter.get(
  '/service-units',
  validate({ query: listServiceUnitsQuerySchema }),
  listServiceUnitsHandler,
);
adminUnitsRouter.post(
  '/service-units',
  validate({ body: createServiceUnitSchema }),
  createServiceUnitHandler,
);
adminUnitsRouter.patch(
  '/service-units/:id',
  validate({ params: idParamsSchema, body: updateServiceUnitSchema }),
  updateServiceUnitHandler,
);
adminUnitsRouter.delete(
  '/service-units/:id',
  validate({ params: idParamsSchema }),
  deactivateServiceUnitHandler,
);

// Routing Rules (BR-06)
adminUnitsRouter.get(
  '/routing-rules',
  validate({ query: listRoutingRulesQuerySchema }),
  listRoutingRulesHandler,
);
adminUnitsRouter.post(
  '/routing-rules',
  validate({ body: upsertRoutingRuleSchema }),
  upsertRoutingRuleHandler,
);
adminUnitsRouter.put(
  '/routing-rules/bulk',
  validate({ body: bulkUpsertRoutingRulesSchema }),
  bulkUpsertRoutingRulesHandler,
);
adminUnitsRouter.patch(
  '/routing-rules/:id',
  validate({ params: idParamsSchema, body: updateRoutingRuleSchema }),
  updateRoutingRuleHandler,
);
adminUnitsRouter.delete(
  '/routing-rules/:id',
  validate({ params: idParamsSchema }),
  deleteRoutingRuleHandler,
);

/**
 * Predefined Rejection Reasons Router (`/api/v1/rejection-reasons`).
 * Accessible to `ADMIN` (global/all) and `SERVICE_OFFICER` / `DORMITORY_OFFICER` (own unit).
 */
export const rejectionReasonsRouter = Router();

rejectionReasonsRouter.use(
  requireAuth,
  requireRole('ADMIN', 'SERVICE_OFFICER', 'DORMITORY_OFFICER'),
);

rejectionReasonsRouter.get(
  '/',
  validate({ query: listRejectionReasonsQuerySchema }),
  listRejectionReasonsHandler,
);
rejectionReasonsRouter.post(
  '/',
  validate({ body: createRejectionReasonSchema }),
  createRejectionReasonHandler,
);
rejectionReasonsRouter.patch(
  '/:id',
  validate({ params: idParamsSchema, body: updateRejectionReasonSchema }),
  updateRejectionReasonHandler,
);
rejectionReasonsRouter.delete(
  '/:id',
  validate({ params: idParamsSchema }),
  deactivateRejectionReasonHandler,
);
