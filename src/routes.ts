import { Router } from 'express';
import { env } from './config/env.js';
import { apiRateLimiter } from './middleware/rateLimit.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { clearanceRouter } from './modules/clearance/clearance.routes.js';
import { officerRouter } from './modules/clearance/officer.routes.js';
import { holdsRouter } from './modules/holds/holds.routes.js';
import { invitationsRouter } from './modules/invitations/invitations.routes.js';
import { studentsRouter } from './modules/students/students.routes.js';
import { rejectionReasonsRouter } from './modules/units/rejectionReasons.routes.js';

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

// Track B — Stage 1 clearance
apiRouter.use('/clearance', clearanceRouter);
apiRouter.use('/officer', officerRouter);
apiRouter.use('/holds', holdsRouter);
apiRouter.use('/rejection-reasons', rejectionReasonsRouter);

// Phase 3+ module routers will be mounted here (/admin, /units, /entities, /holds,
// /clearance, /prerequisites, /certificates, /reports, /audit-logs).
