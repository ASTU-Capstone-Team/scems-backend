import { Router } from 'express';
import { prisma } from '../../config/db.js';
import { requireAuth } from '../../middleware/auth.js';
import { requireRole } from '../../middleware/rbac.js';
import { requireOfficerUnit } from '../clearance/scope.js';

/**
 * Read-only list for the officer reject dialog. Create, update and deactivate belong to the
 * organisation admin track (FR-ADM-03), which can extend this router.
 */
export const rejectionReasonsRouter = Router();

rejectionReasonsRouter.get(
  '/',
  requireAuth,
  requireRole('SERVICE_OFFICER', 'DORMITORY_OFFICER'),
  async (req, res, next) => {
    try {
      const reasons = await prisma.predefinedRejectionReason.findMany({
        where: {
          isActive: true,
          // Own unit plus the global reasons such as "Other"
          OR: [{ serviceUnitId: requireOfficerUnit(req.user!) }, { serviceUnitId: null }],
        },
        orderBy: [{ sortOrder: 'asc' }, { label: 'asc' }],
        select: { id: true, label: true, requiresNote: true, serviceUnitId: true },
      });
      res.status(200).json({ success: true, data: reasons });
    } catch (error) {
      next(error);
    }
  },
);
