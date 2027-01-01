import type { Request, RequestHandler } from 'express';
import { AppError } from '../../middleware/errorHandler.js';
import type { AuthenticatedUser } from '../../types/express.js';
import { approveStep, listOfficerQueue, rejectStep } from './officer.service.js';
import type { ApproveStepInput, OfficerQueueQuery, RejectStepInput } from './officer.validation.js';

function currentUser(req: Request): AuthenticatedUser {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
  }
  return req.user;
}

export const officerQueueHandler: RequestHandler = async (req, res, next) => {
  try {
    const query = req.query as unknown as OfficerQueueQuery;
    const { items, meta } = await listOfficerQueue(currentUser(req), query);
    res.status(200).json({ success: true, data: items, meta });
  } catch (error) {
    next(error);
  }
};

export const approveStepHandler: RequestHandler = async (req, res, next) => {
  try {
    const input = req.body as ApproveStepInput;
    const item = await approveStep(currentUser(req), String(req.params.stepId), input, req);
    res.status(200).json({ success: true, data: item });
  } catch (error) {
    next(error);
  }
};

export const rejectStepHandler: RequestHandler = async (req, res, next) => {
  try {
    const input = req.body as RejectStepInput;
    const item = await rejectStep(currentUser(req), String(req.params.stepId), input, req);
    res.status(200).json({ success: true, data: item });
  } catch (error) {
    next(error);
  }
};
