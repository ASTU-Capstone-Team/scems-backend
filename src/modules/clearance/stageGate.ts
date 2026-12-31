import type { Prisma } from '@prisma/client';
import type { Request } from 'express';
import { enqueueNotification } from '../../integrations/notifications/outbox.service.js';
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
    include: {
      steps: { select: { stageType: true, status: true } },
      student: { select: { userAccount: { select: { id: true, email: true } } } },
    },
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

  const account = request.student.userAccount;
  if (account) {
    const next =
      request.clearanceType === 'ANNUAL'
        ? 'Your request is now with the Office of the Registrar.'
        : 'The academic review comes next.';
    await enqueueNotification(tx, {
      recipientUserId: account.id,
      recipientEmail: account.email,
      eventType: 'CLEARANCE_STAGE1_COMPLETED',
      subject: 'All service units have approved your clearance',
      payload: {
        requestId: request.id,
        message: `Every service unit on your clearance request has approved it. ${next}`,
      },
    });
  }
}
