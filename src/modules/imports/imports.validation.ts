import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { AppError } from '../../middleware/errorHandler.js';

const memoryUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: env.MAX_UPLOAD_BYTES,
    files: 1,
  },
});

export function handleSingleImportFileUpload(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const middleware = memoryUpload.single('file');
  middleware(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        next(
          new AppError(
            400,
            'FILE_TOO_LARGE',
            `Uploaded file exceeds maximum allowed size of ${Math.floor(env.MAX_UPLOAD_BYTES / (1024 * 1024))} MB`,
          ),
        );
        return;
      }
      next(new AppError(400, 'UPLOAD_ERROR', err.message));
      return;
    }
    if (err) {
      next(err);
      return;
    }
    next();
  });
}

export const commitImportBodySchema = z.preprocess(
  (val) => (val && typeof val === 'object' ? val : {}),
  z.object({
    skipInvalid: z.preprocess((val) => {
      if (typeof val === 'string') {
        const normalized = val.trim().toLowerCase();
        if (normalized === 'true' || normalized === '1') return true;
        if (normalized === 'false' || normalized === '0' || normalized === '') return false;
      }
      return val;
    }, z.boolean().default(false)),
  }),
);

export type CommitImportBodyInput = z.infer<typeof commitImportBodySchema>;
