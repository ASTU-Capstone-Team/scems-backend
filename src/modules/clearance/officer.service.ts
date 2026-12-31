import type { Prisma } from '@prisma/client';
import type { Request } from 'express';
import { DEFAULT_TX_OPTIONS, prisma } from '../../config/db.js';
import { enqueueNotification } from '../../integrations/notifications/outbox.service.js';
import { AppError } from '../../middleware/errorHandler.js';
import type { AuthenticatedUser } from '../../types/express.js';
import { buildPaginationMeta, resolvePagination } from '../../utils/pagination.js';
import { recordAudit } from '../audit/audit.service.js';
import { lockStudent } from '../holds/holds.lock.js';
import type { ApproveStepInput, OfficerQueueQuery, RejectStepInput } from './officer.validation.js';
import { stepScopeFor } from './scope.js';
import { completeStageOneIfReady } from './stageGate.js';
import { assertCanApprove, assertStepPending, assertValidRejection } from './step.policy.js';

const queueInclude = {
  serviceUnit: { select: { name: true, isDormitory: true } },
  rejectionReason: { select: { id: true, label: true } },
  request: {
    select: {
      id: true,
      clearanceType: true,
      academicTerm: true,
      remarks: true,
      submittedAt: true,
      overallStatus: true,
      studentId: true,
      student: {
        select: {
          studentId: true,
          fullName: true,
          category: true,
          yearLevel: true,
          college: { select: { name: true } },
          department: { select: { name: true } },
          userAccount: { select: { id: true, email: true } },
        },
      },
    },
  },
} satisfies Prisma.ClearanceStepInclude;

type QueueStep = Prisma.ClearanceStepGetPayload<{ include: typeof queueInclude }>;

function toQueueItem(step: QueueStep, openHoldCount: number) {
  const { student } = step.request;
  return {
    stepId: step.id,
    requestId: step.request.id,
    stageType: step.stageType,
    status: step.status,
    isDormitory: step.serviceUnit?.isDormitory ?? false,
    clearanceType: step.request.clearanceType,
    academicTerm: step.request.academicTerm,
    remarks: step.request.remarks,
    submittedAt: step.request.submittedAt,
    actedAt: step.actedAt,
    resubmittedAt: step.resubmittedAt,
    comment: step.comment,
    rejectionReason: step.rejectionReason,
    studentResubmitNote: step.studentResubmitNote,
    openHoldCount,
    student: {
      studentId: student.studentId,
      fullName: student.fullName,
      category: student.category,
      yearLevel: student.yearLevel,
      college: student.college?.name ?? null,
      department: student.department?.name ?? null,
    },
  };
}

export type OfficerQueueItem = ReturnType<typeof toQueueItem>;

function queueWhere(
  scope: Prisma.ClearanceStepWhereInput,
  query: OfficerQueueQuery,
): Prisma.ClearanceStepWhereInput {
  const submittedAt: Prisma.DateTimeFilter = {};
  if (query.submittedFrom) submittedAt.gte = new Date(`${query.submittedFrom}T00:00:00Z`);
  if (query.submittedTo) {
    // Inclusive of the whole "to" day
    submittedAt.lt = new Date(Date.parse(`${query.submittedTo}T00:00:00Z`) + 86_400_000);
  }

  const contains = query.search ? { contains: query.search, mode: 'insensitive' as const } : null;

  return {
    AND: [
      scope,
      {
        // LOCKED steps are never listed
        status: query.status === 'OPEN' ? { in: ['PENDING', 'REJECTED'] } : query.status,
        request: {
          overallStatus: { not: 'CANCELLED' },
          clearanceType: query.clearanceType,
          submittedAt,
          student: {
            category: query.category,
            ...(contains
              ? {
                  OR: [
                    { studentId: contains },
                    { fullName: contains },
                    { department: { name: contains } },
                  ],
                }
              : {}),
          },
        },
      },
    ],
  };
}

export async function listOfficerQueue(user: AuthenticatedUser, query: OfficerQueueQuery) {
  const where = queueWhere(stepScopeFor(user), query);
  const { page, pageSize, skip, take } = resolvePagination(query.page, query.pageSize);

  const [total, steps] = await Promise.all([
    prisma.clearanceStep.count({ where }),
    prisma.clearanceStep.findMany({
      where,
      include: queueInclude,
      // Open work is first come, first served; decided steps show the latest first
      orderBy:
        query.status === 'APPROVED'
          ? [{ actedAt: 'desc' }, { id: 'asc' }]
          : [{ request: { submittedAt: 'asc' } }, { id: 'asc' }],
      skip,
      take,
    }),
  ]);

  const holdCounts = user.serviceUnitId
    ? await prisma.studentHold.groupBy({
        by: ['studentId'],
        where: {
          serviceUnitId: user.serviceUnitId,
          studentId: { in: steps.map((step) => step.request.studentId) },
          isResolved: false,
        },
        _count: { _all: true },
      })
    : [];
  const countByStudent = new Map(holdCounts.map((row) => [row.studentId, row._count._all]));

  return {
    items: steps.map((step) => toQueueItem(step, countByStudent.get(step.request.studentId) ?? 0)),
    meta: buildPaginationMeta(page, pageSize, total),
  };
}

async function findScopedStep(user: AuthenticatedUser, stepId: string): Promise<QueueStep> {
  const step = await prisma.clearanceStep.findFirst({
    where: { AND: [{ id: stepId }, stepScopeFor(user)] },
    include: queueInclude,
  });
  if (step) {
    if (['FINALIZED', 'CANCELLED'].includes(step.request.overallStatus)) {
      throw new AppError(409, 'REQUEST_CLOSED', 'This clearance request is already closed.');
    }
    return step;
  }

  const exists = await prisma.clearanceStep.count({ where: { id: stepId } });
  if (exists) throw new AppError(403, 'FORBIDDEN', 'This step belongs to another unit');
  throw new AppError(404, 'CLEARANCE_STEP_NOT_FOUND', 'Clearance step not found');
}

const STEP_CHANGED = 'This step was updated by someone else. Refresh the queue.';

interface Decision {
  data: Prisma.ClearanceStepUncheckedUpdateManyInput;
  action: string;
  subject: string;
  message: string;
}

/** Writes a decision only if the step has not changed since it was read, with audit and email. */
async function saveDecision(
  tx: Prisma.TransactionClient,
  step: QueueStep,
  decision: Decision,
  req: Request,
): Promise<QueueStep> {
  const { count } = await tx.clearanceStep.updateMany({
    where: { id: step.id, status: step.status },
    data: { ...decision.data, actedById: req.user?.id ?? null, actedAt: new Date() },
  });
  if (count === 0) throw new AppError(409, 'INVALID_STEP_STATE', STEP_CHANGED);

  const updated = await tx.clearanceStep.findUniqueOrThrow({
    where: { id: step.id },
    include: queueInclude,
  });

  await recordAudit(tx, {
    action: decision.action,
    entityType: 'CLEARANCE_STEP',
    entityId: step.id,
    // Keeps the earlier rejection on record after it is overwritten
    oldValue: {
      status: step.status,
      rejectionReasonId: step.rejectionReason?.id ?? null,
      comment: step.comment,
    },
    newValue: {
      status: updated.status,
      requestId: step.request.id,
      rejectionReasonId: updated.rejectionReason?.id ?? null,
      comment: updated.comment,
      proctorPaperVerified: updated.proctorPaperVerified,
    },
    req,
  });

  const account = step.request.student.userAccount;
  if (account) {
    await enqueueNotification(tx, {
      recipientUserId: account.id,
      recipientEmail: account.email,
      eventType: decision.action,
      subject: decision.subject,
      payload: { requestId: step.request.id, stepId: step.id, message: decision.message },
    });
  }

  return updated;
}

export async function approveStep(
  user: AuthenticatedUser,
  stepId: string,
  input: ApproveStepInput,
  req: Request,
): Promise<OfficerQueueItem> {
  const step = await findScopedStep(user, stepId);
  const unitName = step.serviceUnit?.name ?? 'A clearance unit';
  const isDormitory = step.serviceUnit?.isDormitory ?? false;

  const updated = await prisma.$transaction(async (tx) => {
    // Serialises with hold creation so a hold cannot slip in between the check and the write
    await lockStudent(tx, step.request.studentId);
    const openHoldCount = step.serviceUnitId
      ? await tx.studentHold.count({
          where: {
            studentId: step.request.studentId,
            serviceUnitId: step.serviceUnitId,
            isResolved: false,
          },
        })
      : 0;
    assertCanApprove({
      status: step.status,
      openHoldCount,
      isDormitory,
      proctorPaperVerified: input.proctorPaperVerified,
    });

    const approved = await saveDecision(
      tx,
      step,
      {
        data: {
          status: 'APPROVED',
          comment: input.note ?? null,
          rejectionReasonId: null,
          proctorPaperVerified: isDormitory && input.proctorPaperVerified,
        },
        action: 'CLEARANCE_STEP_APPROVED',
        subject: `${unitName} approved your clearance`,
        message: `${unitName} approved your clearance step.`,
      },
      req,
    );
    await completeStageOneIfReady(tx, step.request.id, req);
    return approved;
  }, DEFAULT_TX_OPTIONS);

  return toQueueItem(updated, 0);
}

export async function rejectStep(
  user: AuthenticatedUser,
  stepId: string,
  input: RejectStepInput,
  req: Request,
): Promise<OfficerQueueItem> {
  const step = await findScopedStep(user, stepId);
  assertStepPending(step.status);

  const reason = input.rejectionReasonId
    ? await prisma.predefinedRejectionReason.findUnique({
        where: { id: input.rejectionReasonId },
        select: { label: true, serviceUnitId: true, requiresNote: true, isActive: true },
      })
    : null;
  assertValidRejection({
    reasonId: input.rejectionReasonId,
    reason,
    comment: input.comment,
    serviceUnitId: step.serviceUnitId,
  });

  const unitName = step.serviceUnit?.name ?? 'A clearance unit';
  const explanation = [reason?.label, input.comment].filter(Boolean).join(': ');

  const updated = await prisma.$transaction(
    (tx) =>
      saveDecision(
        tx,
        step,
        {
          data: {
            status: 'REJECTED',
            rejectionReasonId: input.rejectionReasonId ?? null,
            comment: input.comment ?? null,
            // A note from an earlier re-submission no longer applies
            studentResubmitNote: null,
            resubmittedAt: null,
          },
          action: 'CLEARANCE_STEP_REJECTED',
          subject: `${unitName} rejected your clearance step`,
          message: `${unitName} rejected your clearance step. ${explanation}`,
        },
        req,
      ),
    DEFAULT_TX_OPTIONS,
  );

  const openHoldCount = step.serviceUnitId
    ? await prisma.studentHold.count({
        where: {
          studentId: step.request.studentId,
          serviceUnitId: step.serviceUnitId,
          isResolved: false,
        },
      })
    : 0;
  return toQueueItem(updated, openHoldCount);
}
