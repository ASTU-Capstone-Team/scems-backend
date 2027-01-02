import { Router } from 'express';
import { env } from './config/env.js';
import { apiRateLimiter } from './middleware/rateLimit.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { adminImportsRouter } from './modules/imports/imports.routes.js';
import { invitationsRouter } from './modules/invitations/invitations.routes.js';
import { adminStudentsRouter, studentsRouter } from './modules/students/students.routes.js';
import { adminUsersRouter } from './modules/users/users.routes.js';

export const apiRouter = Router();

apiRouter.use(apiRateLimiter);

apiRouter.get('/', (_req, res) => {
  res.status(200).json({
    success: true,
    data: {
      name: 'ASTU SCEMS API',
      version: '0.2.0',
      docs: env.ENABLE_API_DOCS ? '/api/docs' : null,
      authReference: env.ENABLE_API_DOCS ? '/api/auth/reference' : null,
    },
  });
});

// Phase 2 — Auth, Identity Linking & 72h Invitations
apiRouter.use('/auth', authRouter);
apiRouter.use('/students', studentsRouter);
apiRouter.use('/invitations', invitationsRouter);

// Track A (T2) — Admin Users Directory, Student Roster & Bulk Imports
apiRouter.use('/admin/users', adminUsersRouter);
apiRouter.use('/admin/students', adminStudentsRouter);
apiRouter.use('/admin/imports', adminImportsRouter);

// Phase 3+ module routers will be mounted here (/admin, /units, /entities, /holds,
// /clearance, /prerequisites, /certificates, /reports, /audit-logs).
