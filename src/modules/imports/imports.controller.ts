import type { RequestHandler } from 'express';
import { AppError } from '../../middleware/errorHandler.js';
import {
  commitHoldsImport,
  commitStudentsImport,
  previewHoldsImport,
  previewStudentsImport,
} from './imports.service.js';
import type { CommitImportBodyInput } from './imports.validation.js';

export const previewStudentsImportHandler: RequestHandler = async (req, res, next) => {
  try {
    const preview = await previewStudentsImport(req.file);
    res.status(200).json({ success: true, data: preview });
  } catch (error) {
    next(error);
  }
};

export const commitStudentsImportHandler: RequestHandler = async (req, res, next) => {
  try {
    if (!req.user) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
      return;
    }

    const options = req.body as CommitImportBodyInput;
    const summary = await commitStudentsImport(req.user, req.file, options, req);
    res.status(200).json({ success: true, data: summary });
  } catch (error) {
    next(error);
  }
};

export const previewHoldsImportHandler: RequestHandler = async (req, res, next) => {
  try {
    const preview = await previewHoldsImport(req.file);
    res.status(200).json({ success: true, data: preview });
  } catch (error) {
    next(error);
  }
};

export const commitHoldsImportHandler: RequestHandler = async (req, res, next) => {
  try {
    if (!req.user) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
      return;
    }

    const options = req.body as CommitImportBodyInput;
    const summary = await commitHoldsImport(req.user, req.file, options, req);
    res.status(200).json({ success: true, data: summary });
  } catch (error) {
    next(error);
  }
};
