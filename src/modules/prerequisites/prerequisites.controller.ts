import type { RequestHandler } from 'express';
import { AppError } from '../../middleware/errorHandler.js';
import {
  createPrerequisiteTemplate,
  deactivatePrerequisiteTemplate,
  listPrerequisiteTemplates,
  updatePrerequisiteTemplate,
} from './prerequisites.service.js';
import type {
  CreatePrerequisiteTemplateInput,
  ListPrerequisiteTemplatesQuery,
  UpdatePrerequisiteTemplateInput,
} from './prerequisites.validation.js';

export const listPrerequisiteTemplatesHandler: RequestHandler = async (req, res, next) => {
  try {
    const query = req.query as unknown as ListPrerequisiteTemplatesQuery;
    const { items, meta } = await listPrerequisiteTemplates(query);
    res.status(200).json({ success: true, data: items, meta });
  } catch (error) {
    next(error);
  }
};

export const createPrerequisiteTemplateHandler: RequestHandler = async (req, res, next) => {
  try {
    if (!req.user) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
      return;
    }

    const input = req.body as CreatePrerequisiteTemplateInput;
    const created = await createPrerequisiteTemplate(req.user, input, req);
    res.status(201).json({ success: true, data: created });
  } catch (error) {
    next(error);
  }
};

export const updatePrerequisiteTemplateHandler: RequestHandler = async (req, res, next) => {
  try {
    if (!req.user) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
      return;
    }

    const id = String(req.params.id);
    const input = req.body as UpdatePrerequisiteTemplateInput;
    const updated = await updatePrerequisiteTemplate(req.user, id, input, req);
    res.status(200).json({ success: true, data: updated });
  } catch (error) {
    next(error);
  }
};

export const deactivatePrerequisiteTemplateHandler: RequestHandler = async (req, res, next) => {
  try {
    if (!req.user) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
      return;
    }

    const id = String(req.params.id);
    const deactivated = await deactivatePrerequisiteTemplate(req.user, id, req);
    res.status(200).json({ success: true, data: deactivated });
  } catch (error) {
    next(error);
  }
};
