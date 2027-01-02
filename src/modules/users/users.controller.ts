import type { RequestHandler } from 'express';
import { AppError } from '../../middleware/errorHandler.js';
import {
  getAdminScopeOptions,
  listAdminUsers,
  updateAdminUserScope,
  updateAdminUserStatus,
} from './users.service.js';
import type {
  ListAdminUsersQuery,
  UpdateAdminUserScopeInput,
  UpdateAdminUserStatusInput,
} from './users.validation.js';

export const listAdminUsersHandler: RequestHandler = async (req, res, next) => {
  try {
    const query = req.query as unknown as ListAdminUsersQuery;
    const { items, meta } = await listAdminUsers(query);
    res.status(200).json({ success: true, data: items, meta });
  } catch (error) {
    next(error);
  }
};

export const getAdminScopeOptionsHandler: RequestHandler = async (_req, res, next) => {
  try {
    const options = await getAdminScopeOptions();
    res.status(200).json({ success: true, data: options });
  } catch (error) {
    next(error);
  }
};

export const updateAdminUserStatusHandler: RequestHandler = async (req, res, next) => {
  try {
    if (!req.user) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
      return;
    }

    const id = String(req.params.id);
    const input = req.body as UpdateAdminUserStatusInput;
    const updated = await updateAdminUserStatus(req.user, id, input, req);
    res.status(200).json({ success: true, data: updated });
  } catch (error) {
    next(error);
  }
};

export const updateAdminUserScopeHandler: RequestHandler = async (req, res, next) => {
  try {
    if (!req.user) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
      return;
    }

    const id = String(req.params.id);
    const input = req.body as UpdateAdminUserScopeInput;
    const updated = await updateAdminUserScope(req.user, id, input, req);
    res.status(200).json({ success: true, data: updated });
  } catch (error) {
    next(error);
  }
};
