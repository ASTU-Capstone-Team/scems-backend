import type { RequestHandler } from 'express';
import { AppError } from '../../middleware/errorHandler.js';
import { verifyAndLinkStudentIdentity } from './students.service.js';
import type { VerifyIdentityInput } from './students.validation.js';

export const verifyIdentityHandler: RequestHandler = async (req, res, next) => {
  try {
    if (!req.user) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
      return;
    }

    const input = req.body as VerifyIdentityInput;
    const student = await verifyAndLinkStudentIdentity(req.user.id, input, req);

    res.status(200).json({ success: true, data: student });
  } catch (error) {
    next(error);
  }
};
