import type { Prisma } from '@prisma/client';
import type { Request } from 'express';
import { recordAudit } from '../audit/audit.service.js';
import { isStageOneComplete } from './step.policy.js';
import { advanceToAcademicStage, onEnterRegistrarStage } from './workflow.hooks.js';

/**
 * Moves a request past Stage 1 once its last unit approves. The caller must hold the student lock
 * so that two final approvals cannot each miss the other.
 */
export async function completeStageOneIfReady(
  tx: Prisma.TransactionClient,
  requestId: string,
  req: Request,
): Promise<void> {
  const request = await tx.clearanceRequest.findUniqueOrThrow({
    where: { id: requestId },
    include: { steps: { select: { stageType: true, status: true } } },
  });
  if (request.overallStatus !== 'IN_SERVICE_CLEARANCE' || !isStageOneComplete(request.steps)) {
    return;
  }

  // BR-02 / FR-STU-02: end-of-year clearance skips the department and college
  if (request.clearanceType === 'ANNUAL') {
    await onEnterRegistrarStage(tx, request);
  } else {
    await advanceToAcademicStage(tx, request);
  }

  await recordAudit(tx, {
    action: 'CLEARANCE_STAGE1_COMPLETED',
    entityType: 'CLEARANCE_REQUEST',
    entityId: request.id,
    newValue: { clearanceType: request.clearanceType },
    req,
  });
}
