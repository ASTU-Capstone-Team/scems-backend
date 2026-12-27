import type { RequestHandler } from 'express';
import { AppError } from '../../middleware/errorHandler.js';
import { getStudentVerificationStatus, submitStudentVerification } from './students.service.js';
import type { VerifyIdentityInput } from './students.validation.js';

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
