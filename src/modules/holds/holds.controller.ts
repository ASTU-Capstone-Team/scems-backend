import type { Request, RequestHandler } from 'express';
import { AppError } from '../../middleware/errorHandler.js';
import type { AuthenticatedUser } from '../../types/express.js';
import { createHold, listHolds, resolveHold, updateHold } from './holds.service.js';
import type {
  CreateHoldInput,
  ListHoldsQuery,
  ResolveHoldInput,
  UpdateHoldInput,
} from './holds.validation.js';

function currentUser(req: Request): AuthenticatedUser {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
  }
  return req.user;
}

export const listHoldsHandler: RequestHandler = async (req, res, next) => {
  try {
    const query = req.query as unknown as ListHoldsQuery;
    const { items, meta } = await listHolds(currentUser(req), query);
    res.status(200).json({ success: true, data: items, meta });
  } catch (error) {
    next(error);
  }
};

export const createHoldHandler: RequestHandler = async (req, res, next) => {
  try {
    const hold = await createHold(currentUser(req), req.body as CreateHoldInput, req);
    res.status(201).json({ success: true, data: hold });
  } catch (error) {
    next(error);
  }
};

export const updateHoldHandler: RequestHandler = async (req, res, next) => {
  try {
    const input = req.body as UpdateHoldInput;
    const hold = await updateHold(currentUser(req), String(req.params.id), input, req);
    res.status(200).json({ success: true, data: hold });
  } catch (error) {
    next(error);
  }
};

export const resolveHoldHandler: RequestHandler = async (req, res, next) => {
  try {
    const input = req.body as ResolveHoldInput;
    const hold = await resolveHold(currentUser(req), String(req.params.id), input, req);
    res.status(200).json({ success: true, data: hold });
  } catch (error) {
    next(error);
  }
};
