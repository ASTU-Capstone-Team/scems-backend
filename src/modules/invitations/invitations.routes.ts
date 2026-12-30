import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { sensitiveActionRateLimiter } from '../../middleware/rateLimit.js';
import { requireRole } from '../../middleware/rbac.js';
import { validate } from '../../middleware/validate.js';
import {
  acceptInvitationHandler,
  createInvitationHandler,
  listInvitationsHandler,
  previewInvitationHandler,
  replaceInvitationHandler,
  resendInvitationHandler,
  revokeInvitationHandler,
} from './invitations.controller.js';
import {
  acceptInvitationSchema,
  createInvitationSchema,
  invitationIdParamsSchema,
  invitationTokenParamsSchema,
  listInvitationsQuerySchema,
  replaceInvitationSchema,
} from './invitations.validation.js';

export const invitationsRouter = Router();

// Public token preview & acceptance
invitationsRouter.get(
  '/preview/:token',
  validate({ params: invitationTokenParamsSchema }),
  previewInvitationHandler,
);
invitationsRouter.post(
  '/accept',
  sensitiveActionRateLimiter,
  validate({ body: acceptInvitationSchema }),
  acceptInvitationHandler,
);

// Authenticated inviter routes (Admin, Dept Head, College Dean)
invitationsRouter.use(requireAuth, requireRole('ADMIN', 'DEPT_HEAD', 'COLLEGE_DEAN'));

invitationsRouter.get('/', validate({ query: listInvitationsQuerySchema }), listInvitationsHandler);
invitationsRouter.post('/', validate({ body: createInvitationSchema }), createInvitationHandler);
invitationsRouter.post(
  '/:id/resend',
  validate({ params: invitationIdParamsSchema }),
  resendInvitationHandler,
);
invitationsRouter.post(
  '/:id/revoke',
  validate({ params: invitationIdParamsSchema }),
  revokeInvitationHandler,
);
invitationsRouter.put(
  '/:id/replace',
  validate({ params: invitationIdParamsSchema, body: replaceInvitationSchema }),
  replaceInvitationHandler,
);
