import type { RequestHandler } from 'express';
import { AppError } from '../../middleware/errorHandler.js';
import { getCurrentUserProfile, registerStudentAccount } from './auth.service.js';
import type { RegisterStudentInput } from './auth.validation.js';

export const meHandler: RequestHandler = async (req, res, next) => {
  try {
    if (!req.user) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
      return;
    }

    const profile = await getCurrentUserProfile(req.user.id);
    res.status(200).json({ success: true, data: profile });
  } catch (error) {
    next(error);
  }
};

export const registerStudentHandler: RequestHandler = async (req, res, next) => {
  try {
    const input = req.body as RegisterStudentInput;
    const { profile, headers } = await registerStudentAccount(input, req);

    // Forward Better Auth session Set-Cookie headers so the student is signed in immediately.
    const setCookies = headers.getSetCookie?.() ?? [];
    if (setCookies.length > 0) {
      res.setHeader('Set-Cookie', setCookies);
    } else {
      const single = headers.get('set-cookie');
      if (single) res.setHeader('Set-Cookie', single);
    }

    res.status(201).json({ success: true, data: profile });
  } catch (error) {
    next(error);
  }
};
