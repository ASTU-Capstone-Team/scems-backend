import type { StageType, StepStatus } from '@prisma/client';
import { AppError } from '../../middleware/errorHandler.js';

export function assertStepPending(status: StepStatus): void {
  if (status !== 'PENDING') {
    throw new AppError(
      409,
      'INVALID_STEP_STATE',
      `Only a pending step can be rejected. This step is ${status}.`,
    );
  }
}

/** A rejected step can be approved directly once the student has resolved it (FR-OFF-04). */
function assertApprovable(status: StepStatus): void {
  if (status !== 'PENDING' && status !== 'REJECTED') {
    throw new AppError(
      409,
      'INVALID_STEP_STATE',
      `Only a pending or rejected step can be approved. This step is ${status}.`,
    );
  }
}

const STAGE_ONE: readonly StageType[] = ['SERVICE', 'DORMITORY'];

/** BR-02: the academic and Registrar stages open only when every Stage 1 step is approved. */
export function isStageOneComplete(
  steps: readonly { stageType: StageType; status: StepStatus }[],
): boolean {
  const stageOne = steps.filter((step) => STAGE_ONE.includes(step.stageType));
  return stageOne.length > 0 && stageOne.every((step) => step.status === 'APPROVED');
}

export function assertCanApprove(input: {
  status: StepStatus;
  openHoldCount: number;
  isDormitory: boolean;
  proctorPaperVerified: boolean;
}): void {
  assertApprovable(input.status);

  // BR-07
  if (input.openHoldCount > 0) {
    throw new AppError(
      409,
      'OPEN_HOLDS',
      `Resolve the ${input.openHoldCount} open hold(s) for this student before approving.`,
    );
  }

  // FR-OFF-05
  if (input.isDormitory && !input.proctorPaperVerified) {
    throw new AppError(
      400,
      'PROCTOR_PAPER_REQUIRED',
      'Confirm that you verified the signed proctor inspection paper.',
    );
  }
}

export interface SelectedReason {
  serviceUnitId: string | null;
  requiresNote: boolean;
  isActive: boolean;
}

/** BR-09: a rejection needs a predefined reason or a written one; some reasons need both. */
export function assertValidRejection(input: {
  reasonId?: string | undefined;
  reason: SelectedReason | null;
  comment?: string | undefined;
  serviceUnitId: string | null;
}): void {
  const { reasonId, reason, comment, serviceUnitId } = input;

  if (reasonId) {
    const usable =
      reason?.isActive && (reason.serviceUnitId === null || reason.serviceUnitId === serviceUnitId);
    if (!usable) {
      throw new AppError(
        400,
        'INVALID_REJECTION_REASON',
        'That rejection reason is not available for your unit.',
      );
    }
    if (reason.requiresNote && !comment) {
      throw new AppError(400, 'REJECTION_NOTE_REQUIRED', 'This reason needs an explanation.');
    }
    return;
  }

  if (!comment) {
    throw new AppError(
      400,
      'REJECTION_REASON_REQUIRED',
      'Choose a rejection reason or write an explanation.',
    );
  }
}
