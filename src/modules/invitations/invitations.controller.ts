import type { RequestHandler } from 'express';
import { AppError } from '../../middleware/errorHandler.js';
import {
  acceptInvitation,
  createInvitation,
  listInvitations,
  previewInvitationToken,
  replaceInvitationEmail,
  resendInvitation,
  revokeInvitation,
} from './invitations.service.js';
import type {
  AcceptInvitationInput,
  CreateInvitationInput,
  ListInvitationsQuery,
  ReplaceInvitationInput,
} from './invitations.validation.js';

export const listInvitationsHandler: RequestHandler = async (req, res, next) => {
  try {
    if (!req.user) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
      return;
    }

    const query = req.query as unknown as ListInvitationsQuery;
    const { items, meta } = await listInvitations(req.user, query);
    res.status(200).json({ success: true, data: items, meta });
  } catch (error) {
    next(error);
  }
};

export const createInvitationHandler: RequestHandler = async (req, res, next) => {
  try {
    if (!req.user) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
      return;
    }

    const input = req.body as CreateInvitationInput;
    const invitation = await createInvitation(req.user, input, req);
    res.status(201).json({ success: true, data: invitation });
  } catch (error) {
    next(error);
  }
};

export const previewInvitationHandler: RequestHandler = async (req, res, next) => {
  try {
    const token = String(req.params.token);
    const invitation = await previewInvitationToken(token);
    res.status(200).json({ success: true, data: invitation });
  } catch (error) {
    next(error);
  }
};

export const acceptInvitationHandler: RequestHandler = async (req, res, next) => {
  try {
    const input = req.body as AcceptInvitationInput;
    const user = await acceptInvitation(input, req);
    res.status(201).json({ success: true, data: user });
  } catch (error) {
    next(error);
  }
};

export const resendInvitationHandler: RequestHandler = async (req, res, next) => {
  try {
    if (!req.user) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
      return;
    }

    const id = String(req.params.id);
    const invitation = await resendInvitation(req.user, id, req);
    res.status(200).json({ success: true, data: invitation });
  } catch (error) {
    next(error);
  }
};

export const revokeInvitationHandler: RequestHandler = async (req, res, next) => {
  try {
    if (!req.user) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
      return;
    }

    const id = String(req.params.id);
    const invitation = await revokeInvitation(req.user, id, req);
    res.status(200).json({ success: true, data: invitation });
  } catch (error) {
    next(error);
  }
};

export const replaceInvitationHandler: RequestHandler = async (req, res, next) => {
  try {
    if (!req.user) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
      return;
    }

    const id = String(req.params.id);
    const input = req.body as ReplaceInvitationInput;
    const invitation = await replaceInvitationEmail(req.user, id, input, req);
    res.status(200).json({ success: true, data: invitation });
  } catch (error) {
    next(error);
  }
};
