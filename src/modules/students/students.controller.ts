import type { RequestHandler } from 'express';
import { AppError } from '../../middleware/errorHandler.js';
import {
  confirmStudentProfile,
  getStudentVerificationStatus,
  listAcademicUnits,
  submitStudentVerification,
} from './students.service.js';
import type { ConfirmStudentProfileInput, VerifyIdentityInput } from './students.validation.js';

export const verifyIdentityHandler: RequestHandler = async (req, res, next) => {
  try {
    if (!req.user) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
      return;
    }

    const input = req.body as VerifyIdentityInput;
    const queued = await submitStudentVerification(req.user.id, input, req);

    res.status(202).json({ success: true, data: queued });
  } catch (error) {
    next(error);
  }
};

export const verificationStatusHandler: RequestHandler = async (req, res, next) => {
  try {
    if (!req.user) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
      return;
    }

    const status = await getStudentVerificationStatus(req.user.id);
    res.status(200).json({ success: true, data: status });
  } catch (error) {
    next(error);
  }
};

export const confirmProfileHandler: RequestHandler = async (req, res, next) => {
  try {
    if (!req.user) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
      return;
    }

    const input = req.body as ConfirmStudentProfileInput;
    const confirmed = await confirmStudentProfile(req.user.id, input, req);
    res.status(200).json({ success: true, data: confirmed });
  } catch (error) {
    next(error);
  }
};

export const listAcademicUnitsHandler: RequestHandler = async (_req, res, next) => {
  try {
    const colleges = await listAcademicUnits();
    res.status(200).json({ success: true, data: colleges });
  } catch (error) {
    next(error);
  }
};
