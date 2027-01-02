import type { RequestHandler } from 'express';
import { AppError } from '../../middleware/errorHandler.js';
import {
  bulkUpsertRoutingRules,
  createCollege,
  createDepartment,
  createRejectionReason,
  createServiceUnit,
  deactivateCollege,
  deactivateDepartment,
  deactivateRejectionReason,
  deactivateServiceUnit,
  deleteRoutingRule,
  listColleges,
  listDepartments,
  listRejectionReasons,
  listRoutingRules,
  listServiceUnits,
  updateCollege,
  updateDepartment,
  updateRejectionReason,
  updateRoutingRule,
  updateServiceUnit,
  upsertRoutingRule,
} from './units.service.js';
import type {
  BulkUpsertRoutingRulesInput,
  CreateCollegeInput,
  CreateDepartmentInput,
  CreateRejectionReasonInput,
  CreateServiceUnitInput,
  ListCollegesQuery,
  ListDepartmentsQuery,
  ListRejectionReasonsQuery,
  ListRoutingRulesQuery,
  ListServiceUnitsQuery,
  UpdateCollegeInput,
  UpdateDepartmentInput,
  UpdateRejectionReasonInput,
  UpdateRoutingRuleInput,
  UpdateServiceUnitInput,
  UpsertRoutingRuleInput,
} from './units.validation.js';

// =============================================================================
// COLLEGES
// =============================================================================

export const listCollegesHandler: RequestHandler = async (req, res, next) => {
  try {
    const query = req.query as unknown as ListCollegesQuery;
    const { items, meta } = await listColleges(query);
    res.status(200).json({ success: true, data: items, meta });
  } catch (error) {
    next(error);
  }
};

export const createCollegeHandler: RequestHandler = async (req, res, next) => {
  try {
    const input = req.body as CreateCollegeInput;
    const college = await createCollege(input, req);
    res.status(201).json({ success: true, data: college });
  } catch (error) {
    next(error);
  }
};

export const updateCollegeHandler: RequestHandler = async (req, res, next) => {
  try {
    const id = String(req.params.id);
    const input = req.body as UpdateCollegeInput;
    const college = await updateCollege(id, input, req);
    res.status(200).json({ success: true, data: college });
  } catch (error) {
    next(error);
  }
};

export const deactivateCollegeHandler: RequestHandler = async (req, res, next) => {
  try {
    const id = String(req.params.id);
    const college = await deactivateCollege(id, req);
    res.status(200).json({ success: true, data: college });
  } catch (error) {
    next(error);
  }
};

// =============================================================================
// DEPARTMENTS
// =============================================================================

export const listDepartmentsHandler: RequestHandler = async (req, res, next) => {
  try {
    const query = req.query as unknown as ListDepartmentsQuery;
    const { items, meta } = await listDepartments(query);
    res.status(200).json({ success: true, data: items, meta });
  } catch (error) {
    next(error);
  }
};

export const createDepartmentHandler: RequestHandler = async (req, res, next) => {
  try {
    const input = req.body as CreateDepartmentInput;
    const department = await createDepartment(input, req);
    res.status(201).json({ success: true, data: department });
  } catch (error) {
    next(error);
  }
};

export const updateDepartmentHandler: RequestHandler = async (req, res, next) => {
  try {
    const id = String(req.params.id);
    const input = req.body as UpdateDepartmentInput;
    const department = await updateDepartment(id, input, req);
    res.status(200).json({ success: true, data: department });
  } catch (error) {
    next(error);
  }
};

export const deactivateDepartmentHandler: RequestHandler = async (req, res, next) => {
  try {
    const id = String(req.params.id);
    const department = await deactivateDepartment(id, req);
    res.status(200).json({ success: true, data: department });
  } catch (error) {
    next(error);
  }
};

// =============================================================================
// SERVICE UNITS
// =============================================================================

export const listServiceUnitsHandler: RequestHandler = async (req, res, next) => {
  try {
    const query = req.query as unknown as ListServiceUnitsQuery;
    const { items, meta } = await listServiceUnits(query);
    res.status(200).json({ success: true, data: items, meta });
  } catch (error) {
    next(error);
  }
};

export const createServiceUnitHandler: RequestHandler = async (req, res, next) => {
  try {
    const input = req.body as CreateServiceUnitInput;
    const unit = await createServiceUnit(input, req);
    res.status(201).json({ success: true, data: unit });
  } catch (error) {
    next(error);
  }
};

export const updateServiceUnitHandler: RequestHandler = async (req, res, next) => {
  try {
    const id = String(req.params.id);
    const input = req.body as UpdateServiceUnitInput;
    const unit = await updateServiceUnit(id, input, req);
    res.status(200).json({ success: true, data: unit });
  } catch (error) {
    next(error);
  }
};

export const deactivateServiceUnitHandler: RequestHandler = async (req, res, next) => {
  try {
    const id = String(req.params.id);
    const unit = await deactivateServiceUnit(id, req);
    res.status(200).json({ success: true, data: unit });
  } catch (error) {
    next(error);
  }
};

// =============================================================================
// ROUTING RULES
// =============================================================================

export const listRoutingRulesHandler: RequestHandler = async (req, res, next) => {
  try {
    const query = req.query as unknown as ListRoutingRulesQuery;
    const rules = await listRoutingRules(query);
    res.status(200).json({ success: true, data: rules });
  } catch (error) {
    next(error);
  }
};

export const upsertRoutingRuleHandler: RequestHandler = async (req, res, next) => {
  try {
    const input = req.body as UpsertRoutingRuleInput;
    const rule = await upsertRoutingRule(input, req);
    res.status(200).json({ success: true, data: rule });
  } catch (error) {
    next(error);
  }
};

export const bulkUpsertRoutingRulesHandler: RequestHandler = async (req, res, next) => {
  try {
    const input = req.body as BulkUpsertRoutingRulesInput;
    const rules = await bulkUpsertRoutingRules(input, req);
    res.status(200).json({ success: true, data: rules });
  } catch (error) {
    next(error);
  }
};

export const updateRoutingRuleHandler: RequestHandler = async (req, res, next) => {
  try {
    const id = String(req.params.id);
    const input = req.body as UpdateRoutingRuleInput;
    const rule = await updateRoutingRule(id, input, req);
    res.status(200).json({ success: true, data: rule });
  } catch (error) {
    next(error);
  }
};

export const deleteRoutingRuleHandler: RequestHandler = async (req, res, next) => {
  try {
    const id = String(req.params.id);
    const result = await deleteRoutingRule(id, req);
    res.status(200).json({ success: true, data: result });
  } catch (error) {
    next(error);
  }
};

// =============================================================================
// REJECTION REASONS
// =============================================================================

export const listRejectionReasonsHandler: RequestHandler = async (req, res, next) => {
  try {
    if (!req.user) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
      return;
    }

    const query = req.query as unknown as ListRejectionReasonsQuery;
    const reasons = await listRejectionReasons(req.user, query);
    res.status(200).json({ success: true, data: reasons });
  } catch (error) {
    next(error);
  }
};

export const createRejectionReasonHandler: RequestHandler = async (req, res, next) => {
  try {
    if (!req.user) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
      return;
    }

    const input = req.body as CreateRejectionReasonInput;
    const reason = await createRejectionReason(req.user, input, req);
    res.status(201).json({ success: true, data: reason });
  } catch (error) {
    next(error);
  }
};

export const updateRejectionReasonHandler: RequestHandler = async (req, res, next) => {
  try {
    if (!req.user) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
      return;
    }

    const id = String(req.params.id);
    const input = req.body as UpdateRejectionReasonInput;
    const reason = await updateRejectionReason(req.user, id, input, req);
    res.status(200).json({ success: true, data: reason });
  } catch (error) {
    next(error);
  }
};

export const deactivateRejectionReasonHandler: RequestHandler = async (req, res, next) => {
  try {
    if (!req.user) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
      return;
    }

    const id = String(req.params.id);
    const reason = await deactivateRejectionReason(req.user, id, req);
    res.status(200).json({ success: true, data: reason });
  } catch (error) {
    next(error);
  }
};
