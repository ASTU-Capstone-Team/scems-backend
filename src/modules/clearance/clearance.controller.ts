import type { Request, RequestHandler } from 'express';
import { AppError } from '../../middleware/errorHandler.js';
import type { AuthenticatedUser } from '../../types/express.js';
import {
  createClearanceRequest,
  getClearanceRequest,
  listMyClearanceRequests,
  resubmitStep,
} from './clearance.service.js';
import type { CreateClearanceRequestInput, ResubmitStepInput } from './clearance.validation.js';

function currentUser(req: Request): AuthenticatedUser {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication required');
  }
  return req.user;
}

export const createClearanceRequestHandler: RequestHandler = async (req, res, next) => {
  try {
    const input = req.body as CreateClearanceRequestInput;
    const request = await createClearanceRequest(currentUser(req), input, req);
    res.status(201).json({ success: true, data: request });
  } catch (error) {
    next(error);
  }
};

export const listMyClearanceRequestsHandler: RequestHandler = async (req, res, next) => {
  try {
    // requireVerifiedStudent guarantees linkedStudentId
    const requests = await listMyClearanceRequests(currentUser(req).linkedStudentId!);
    res.status(200).json({ success: true, data: requests });
  } catch (error) {
    next(error);
  }
};

export const getClearanceRequestHandler: RequestHandler = async (req, res, next) => {
  try {
    const request = await getClearanceRequest(currentUser(req), String(req.params.id));
    res.status(200).json({ success: true, data: request });
  } catch (error) {
    next(error);
  }
};

export const resubmitStepHandler: RequestHandler = async (req, res, next) => {
  try {
    const input = req.body as ResubmitStepInput;
    const stepId = String(req.params.stepId);
    const request = await resubmitStep(currentUser(req), stepId, input, req);
    res.status(200).json({ success: true, data: request });
  } catch (error) {
    next(error);
  }
};
