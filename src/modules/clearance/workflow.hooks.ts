import type { ClearanceRequest, Prisma } from '@prisma/client';

/**
 * Stage transitions that other tracks build on. Both run inside the caller's transaction, so a
 * failure rolls back the approval that triggered them.
 */

/**
 * Opens the Registrar stage. Called here for end-of-year clearance once Stage 1 is done, and by
 * the academic track after the College Dean approves.
 */
export async function onEnterRegistrarStage(
  tx: Prisma.TransactionClient,
  request: ClearanceRequest,
): Promise<void> {
  await tx.clearanceStep.create({
    data: { requestId: request.id, stageType: 'REGISTRAR', stageOrder: 4, status: 'PENDING' },
  });
  await tx.clearanceRequest.update({
    where: { id: request.id },
    data: { overallStatus: 'PENDING_REGISTRAR', currentStage: 'REGISTRAR' },
  });
  // Prerequisite track: attachPrerequisiteTemplates(tx, request) goes here
}

/**
 * Opens Stages 2 and 3 for every type except end-of-year clearance.
 * The academic track implements this; until then the request stays in Stage 1.
 */
export async function advanceToAcademicStage(
  _tx: Prisma.TransactionClient,
  _request: ClearanceRequest,
): Promise<void> {}
