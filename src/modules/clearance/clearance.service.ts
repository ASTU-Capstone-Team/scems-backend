import type { Prisma } from '@prisma/client';
import type { Request } from 'express';
import { DEFAULT_TX_OPTIONS, prisma } from '../../config/db.js';
import { env } from '../../config/env.js';
import {
  enqueueNotification,
  type EnqueueNotificationInput,
} from '../../integrations/notifications/outbox.service.js';
import { studentSyncService } from '../../integrations/studentSync/prismaStudentSync.service.js';
import { AppError } from '../../middleware/errorHandler.js';
import type { AuthenticatedUser } from '../../types/express.js';
import { isPrismaUniqueError } from '../../utils/prismaErrors.js';
import { recordAudit } from '../audit/audit.service.js';
import { assertAcademicTerm, assertEligible, buildStageOneSteps } from './clearance.policy.js';
import type { CreateClearanceRequestInput, ResubmitStepInput } from './clearance.validation.js';

const requestInclude = {
  student: {
    select: {
      studentId: true,
      fullName: true,
      category: true,
      college: { select: { id: true, code: true, name: true } },
      department: { select: { id: true, code: true, name: true } },
    },
  },
  steps: {
    orderBy: [{ stageOrder: 'asc' }, { serviceUnit: { displayOrder: 'asc' } }],
    include: {
      serviceUnit: { select: { id: true, code: true, name: true, isDormitory: true } },
      entity: { select: { id: true, name: true } },
      department: { select: { name: true } },
      college: { select: { name: true } },
      rejectionReason: { select: { id: true, label: true } },
    },
  },
} satisfies Prisma.ClearanceRequestInclude;

type RequestRecord = Prisma.ClearanceRequestGetPayload<{ include: typeof requestInclude }>;
type StepRecord = RequestRecord['steps'][number];

function stepTitle(step: StepRecord): string {
  if (step.serviceUnit) return step.serviceUnit.name;
  if (step.entity) return step.entity.name;
  if (step.stageType === 'DEPT_HEAD') return `${step.department?.name ?? 'Department'} Head`;
  if (step.stageType === 'COLLEGE_DEAN') return `${step.college?.name ?? 'College'} Dean`;
  return 'Office of the Registrar';
}

async function findOpenHolds(studentId: string, serviceUnitIds: string[]) {
  if (serviceUnitIds.length === 0) return [];
  return prisma.studentHold.findMany({
    where: { studentId, serviceUnitId: { in: serviceUnitIds }, isResolved: false },
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      serviceUnitId: true,
      reason: true,
      amountEtb: true,
      replacementItem: true,
      createdAt: true,
    },
  });
}

type OpenHold = Awaited<ReturnType<typeof findOpenHolds>>[number];

function toRequestView(request: RequestRecord, holds: OpenHold[]) {
  return {
    id: request.id,
    clearanceType: request.clearanceType,
    academicTerm: request.academicTerm,
    overallStatus: request.overallStatus,
    currentStage: request.currentStage,
    remarks: request.remarks,
    submittedAt: request.submittedAt,
    finalizedAt: request.finalizedAt,
    student: request.student,
    steps: request.steps.map((step) => ({
      id: step.id,
      stageType: step.stageType,
      stageOrder: step.stageOrder,
      status: step.status,
      title: stepTitle(step),
      serviceUnit: step.serviceUnit,
      physicalPresenceRequired: step.physicalPresenceRequired,
      physicalPresenceNote: step.physicalPresenceNote,
      rejectionReason: step.rejectionReason,
      comment: step.comment,
      studentResubmitNote: step.studentResubmitNote,
      resubmittedAt: step.resubmittedAt,
      actedAt: step.actedAt,
      createdAt: step.createdAt,
      updatedAt: step.updatedAt,
      openHolds: holds
        .filter((hold) => hold.serviceUnitId === step.serviceUnitId)
        .map((hold) => ({
          id: hold.id,
          reason: hold.reason,
          amountEtb: hold.amountEtb?.toFixed(2) ?? null,
          replacementItem: hold.replacementItem,
          createdAt: hold.createdAt,
        })),
    })),
  };
}

export type ClearanceRequestView = ReturnType<typeof toRequestView>;

async function withOpenHolds(request: RequestRecord): Promise<ClearanceRequestView> {
  const unitIds = request.steps.flatMap((step) => step.serviceUnitId ?? []);
  return toRequestView(request, await findOpenHolds(request.studentId, unitIds));
}

const DUPLICATE_MESSAGE =
  'You already have an active request of this clearance type for this academic term.';

export async function createClearanceRequest(
  user: AuthenticatedUser,
  input: CreateClearanceRequestInput,
  req: Request,
): Promise<ClearanceRequestView> {
  const student = user.linkedStudentId
    ? await studentSyncService.getStudentById(user.linkedStudentId)
    : null;
  if (!student) {
    throw new AppError(404, 'STUDENT_NOT_LINKED', 'No linked student record found');
  }

  // BR-17: routing depends on the profile the student has reviewed and confirmed
  const { category } = student;
  if (!student.profileConfirmedAt || !category) {
    throw new AppError(
      409,
      'PROFILE_NOT_CONFIRMED',
      'Confirm your academic profile before applying for clearance.',
    );
  }

  assertAcademicTerm(input.academicTerm, new Date(), env.ACADEMIC_YEAR_ADVANCE_MONTH);
  assertEligible(input.clearanceType, student.academicStatus);

  const duplicate = await prisma.clearanceRequest.findFirst({
    where: {
      studentId: student.id,
      clearanceType: input.clearanceType,
      academicTerm: input.academicTerm,
      overallStatus: { notIn: ['FINALIZED', 'CANCELLED'] },
    },
    select: { id: true },
  });
  if (duplicate) {
    throw new AppError(409, 'DUPLICATE_ACTIVE_REQUEST', DUPLICATE_MESSAGE);
  }

  try {
    const created = await prisma.$transaction(async (tx) => {
      const rules = await tx.routingRule.findMany({
        where: {
          studentCategory: category,
          isDormResident: student.isDormResident,
          clearanceType: input.clearanceType,
          isRequired: true,
          serviceUnit: { isActive: true },
        },
        select: { serviceUnit: { select: { id: true, isDormitory: true, displayOrder: true } } },
      });
      const steps = buildStageOneSteps(rules.map((rule) => rule.serviceUnit));

      const request = await tx.clearanceRequest.create({
        data: {
          studentId: student.id,
          clearanceType: input.clearanceType,
          academicTerm: input.academicTerm,
          remarks: input.remarks,
          steps: { create: steps },
        },
        include: requestInclude,
      });

      await recordAudit(tx, {
        action: 'CLEARANCE_REQUEST_SUBMITTED',
        entityType: 'CLEARANCE_REQUEST',
        entityId: request.id,
        newValue: {
          clearanceType: request.clearanceType,
          academicTerm: request.academicTerm,
          serviceUnitIds: steps.map((step) => step.serviceUnitId),
        },
        req,
      });

      await enqueueNotification(tx, {
        recipientUserId: user.id,
        recipientEmail: user.email,
        eventType: 'CLEARANCE_REQUEST_SUBMITTED',
        subject: 'Your clearance request was submitted',
        payload: {
          requestId: request.id,
          message: `Your ${request.clearanceType.replace('_', ' ')} clearance request for ${request.academicTerm} was submitted to ${steps.length} unit(s). Track its progress in SCEMS.`,
        },
      });

      return request;
    }, DEFAULT_TX_OPTIONS);

    return withOpenHolds(created);
  } catch (error) {
    // The partial unique index is the final guard when two submissions race (BR-01)
    if (isPrismaUniqueError(error)) {
      throw new AppError(409, 'DUPLICATE_ACTIVE_REQUEST', DUPLICATE_MESSAGE);
    }
    throw error;
  }
}

export async function listMyClearanceRequests(
  linkedStudentId: string,
): Promise<ClearanceRequestView[]> {
  const requests = await prisma.clearanceRequest.findMany({
    where: { studentId: linkedStudentId },
    orderBy: { submittedAt: 'desc' },
    include: requestInclude,
  });

  const unitIds = [
    ...new Set(requests.flatMap((r) => r.steps.flatMap((step) => step.serviceUnitId ?? []))),
  ];
  const holds = await findOpenHolds(linkedStudentId, unitIds);
  return requests.map((request) => toRequestView(request, holds));
}

/**
 * Owner students and the Registrar see the whole request. Service and dormitory officers see only
 * their own unit's step (BR-10). Later tracks extend this for validators, heads and deans.
 */
export async function getClearanceRequest(
  user: AuthenticatedUser,
  requestId: string,
): Promise<ClearanceRequestView> {
  const request = await prisma.clearanceRequest.findUnique({
    where: { id: requestId },
    include: requestInclude,
  });
  if (!request) {
    throw new AppError(404, 'CLEARANCE_REQUEST_NOT_FOUND', 'Clearance request not found');
  }

  const forbidden = new AppError(403, 'FORBIDDEN', 'You do not have access to this request');

  switch (user.role) {
    case 'STUDENT':
      if (request.studentId !== user.linkedStudentId) throw forbidden;
      return withOpenHolds(request);
    case 'REGISTRAR':
      return withOpenHolds(request);
    case 'SERVICE_OFFICER':
    case 'DORMITORY_OFFICER': {
      const steps = request.steps.filter(
        (step) => user.serviceUnitId !== null && step.serviceUnitId === user.serviceUnitId,
      );
      if (steps.length === 0) throw forbidden;
      return withOpenHolds({ ...request, steps });
    }
    default:
      throw forbidden;
  }
}

/** Queues the same message for every active officer of a unit. Other stages have no unit. */
async function notifyUnitOfficers(
  tx: Prisma.TransactionClient,
  serviceUnitId: string | null,
  notification: Pick<EnqueueNotificationInput, 'eventType' | 'subject' | 'payload'>,
): Promise<void> {
  // Without this guard a null unit would match officers who have no unit assigned
  if (!serviceUnitId) return;
  const officers = await tx.user.findMany({
    where: {
      serviceUnitId,
      isActive: true,
      role: { in: ['SERVICE_OFFICER', 'DORMITORY_OFFICER'] },
    },
    select: { id: true, email: true },
  });
  for (const officer of officers) {
    await enqueueNotification(tx, {
      ...notification,
      recipientUserId: officer.id,
      recipientEmail: officer.email,
    });
  }
}

/** Sends one rejected step back to its unit. Every other step keeps its status (FR-STU-04). */
export async function resubmitStep(
  user: AuthenticatedUser,
  stepId: string,
  input: ResubmitStepInput,
  req: Request,
): Promise<ClearanceRequestView> {
  const step = await prisma.clearanceStep.findUnique({
    where: { id: stepId },
    include: {
      request: {
        select: {
          id: true,
          studentId: true,
          overallStatus: true,
          student: { select: { studentId: true, fullName: true } },
        },
      },
    },
  });
  if (!step) {
    throw new AppError(404, 'CLEARANCE_STEP_NOT_FOUND', 'Clearance step not found');
  }
  if (step.request.studentId !== user.linkedStudentId) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have access to this request');
  }
  if (['FINALIZED', 'CANCELLED'].includes(step.request.overallStatus)) {
    throw new AppError(409, 'REQUEST_CLOSED', 'This clearance request is already closed.');
  }

  await prisma.$transaction(async (tx) => {
    const { count } = await tx.clearanceStep.updateMany({
      where: { id: step.id, status: 'REJECTED' },
      // The reason and comment stay so the officer can see what was rejected
      data: {
        status: 'PENDING',
        studentResubmitNote: input.note ?? null,
        resubmittedAt: new Date(),
      },
    });
    if (count === 0) {
      throw new AppError(409, 'STEP_NOT_REJECTED', 'Only a rejected step can be re-submitted.');
    }
    await recordAudit(tx, {
      action: 'CLEARANCE_STEP_RESUBMITTED',
      entityType: 'CLEARANCE_STEP',
      entityId: step.id,
      oldValue: { status: step.status },
      newValue: { status: 'PENDING', requestId: step.request.id, note: input.note ?? null },
      req,
    });
    await notifyUnitOfficers(tx, step.serviceUnitId, {
      eventType: 'CLEARANCE_STEP_RESUBMITTED',
      subject: 'A clearance step was re-submitted',
      payload: {
        requestId: step.request.id,
        stepId: step.id,
        message: `${step.request.student.fullName} (${step.request.student.studentId}) re-submitted a rejected step. It is waiting in your unit queue.${input.note ? ` Their note: ${input.note}` : ''}`,
      },
    });
  }, DEFAULT_TX_OPTIONS);

  return getClearanceRequest(user, step.request.id);
}
