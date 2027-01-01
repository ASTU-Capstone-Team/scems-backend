import type { Prisma } from '@prisma/client';
import type { Request } from 'express';
import { DEFAULT_TX_OPTIONS, prisma } from '../../config/db.js';
import { enqueueNotification } from '../../integrations/notifications/outbox.service.js';
import { AppError } from '../../middleware/errorHandler.js';
import type { AuthenticatedUser } from '../../types/express.js';
import { buildPaginationMeta, resolvePagination } from '../../utils/pagination.js';
import { recordAudit } from '../audit/audit.service.js';
import { requireOfficerUnit } from '../clearance/scope.js';
import { lockStudent } from './holds.lock.js';
import { assertHoldAmountAllowed } from './holds.policy.js';
import type {
  CreateHoldInput,
  ListHoldsQuery,
  ResolveHoldInput,
  UpdateHoldInput,
} from './holds.validation.js';

const holdInclude = {
  student: { select: { studentId: true, fullName: true } },
  serviceUnit: { select: { isDormitory: true } },
} satisfies Prisma.StudentHoldInclude;

type HoldRecord = Prisma.StudentHoldGetPayload<{ include: typeof holdInclude }>;

function toHoldView(hold: HoldRecord) {
  return {
    id: hold.id,
    student: hold.student,
    reason: hold.reason,
    amountEtb: hold.amountEtb?.toFixed(2) ?? null,
    replacementItem: hold.replacementItem,
    isResolved: hold.isResolved,
    resolvedAt: hold.resolvedAt,
    resolutionNote: hold.resolutionNote,
    createdAt: hold.createdAt,
    updatedAt: hold.updatedAt,
  };
}

export type HoldView = ReturnType<typeof toHoldView>;

function auditValue(hold: HoldRecord): Prisma.InputJsonValue {
  return {
    studentId: hold.student.studentId,
    reason: hold.reason,
    amountEtb: hold.amountEtb?.toFixed(2) ?? null,
    replacementItem: hold.replacementItem,
    isResolved: hold.isResolved,
    resolutionNote: hold.resolutionNote,
  };
}

export async function listHolds(user: AuthenticatedUser, query: ListHoldsQuery) {
  const contains = query.search ? { contains: query.search, mode: 'insensitive' as const } : null;

  const where: Prisma.StudentHoldWhereInput = {
    serviceUnitId: requireOfficerUnit(user),
    ...(query.status === 'ALL' ? {} : { isResolved: query.status === 'RESOLVED' }),
    student: {
      ...(query.studentId
        ? { studentId: { equals: query.studentId, mode: 'insensitive' as const } }
        : {}),
      ...(contains ? { OR: [{ studentId: contains }, { fullName: contains }] } : {}),
    },
  };
  const { page, pageSize, skip, take } = resolvePagination(query.page, query.pageSize);

  const [total, holds] = await Promise.all([
    prisma.studentHold.count({ where }),
    prisma.studentHold.findMany({
      where,
      include: holdInclude,
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      skip,
      take,
    }),
  ]);

  return { items: holds.map(toHoldView), meta: buildPaginationMeta(page, pageSize, total) };
}

export async function createHold(
  user: AuthenticatedUser,
  input: CreateHoldInput,
  req: Request,
): Promise<HoldView> {
  const serviceUnitId = requireOfficerUnit(user);
  const [student, unit] = await Promise.all([
    prisma.student.findFirst({
      where: { studentId: { equals: input.studentId, mode: 'insensitive' } },
      select: { id: true, userAccount: { select: { id: true, email: true } } },
    }),
    prisma.serviceUnit.findUniqueOrThrow({
      where: { id: serviceUnitId },
      select: { name: true, isDormitory: true },
    }),
  ]);
  if (!student) {
    throw new AppError(404, 'STUDENT_NOT_FOUND', 'No student found with that Student ID');
  }
  assertHoldAmountAllowed(unit.isDormitory, input.amountEtb);

  const hold = await prisma.$transaction(async (tx) => {
    await lockStudent(tx, student.id);
    const created = await tx.studentHold.create({
      data: {
        studentId: student.id,
        serviceUnitId,
        reason: input.reason,
        amountEtb: input.amountEtb,
        replacementItem: input.replacementItem,
        createdById: user.id,
      },
      include: holdInclude,
    });
    await recordAudit(tx, {
      action: 'STUDENT_HOLD_CREATED',
      entityType: 'STUDENT_HOLD',
      entityId: created.id,
      newValue: auditValue(created),
      req,
    });
    if (student.userAccount) {
      await enqueueNotification(tx, {
        recipientUserId: student.userAccount.id,
        recipientEmail: student.userAccount.email,
        eventType: 'STUDENT_HOLD_CREATED',
        subject: `${unit.name} added a hold on your record`,
        payload: {
          holdId: created.id,
          message: `${unit.name} added a hold: ${created.reason}. Resolve it with the unit so your clearance can be approved.`,
        },
      });
    }
    return created;
  }, DEFAULT_TX_OPTIONS);

  return toHoldView(hold);
}

async function findOwnOpenHold(user: AuthenticatedUser, holdId: string): Promise<HoldRecord> {
  const serviceUnitId = requireOfficerUnit(user);
  const hold = await prisma.studentHold.findUnique({
    where: { id: holdId },
    include: holdInclude,
  });
  if (!hold) throw new AppError(404, 'HOLD_NOT_FOUND', 'Hold not found');
  if (hold.serviceUnitId !== serviceUnitId) {
    throw new AppError(403, 'FORBIDDEN', 'This hold belongs to another unit');
  }
  if (hold.isResolved) {
    throw new AppError(409, 'HOLD_ALREADY_RESOLVED', 'This hold is already resolved');
  }
  return hold;
}

async function changeOpenHold(
  current: HoldRecord,
  data: Prisma.StudentHoldUncheckedUpdateManyInput,
  action: string,
  req: Request,
): Promise<HoldView> {
  const updated = await prisma.$transaction(async (tx) => {
    const { count } = await tx.studentHold.updateMany({
      where: { id: current.id, isResolved: false },
      data,
    });
    if (count === 0) {
      throw new AppError(409, 'HOLD_ALREADY_RESOLVED', 'This hold is already resolved');
    }
    const hold = await tx.studentHold.findUniqueOrThrow({
      where: { id: current.id },
      include: holdInclude,
    });
    await recordAudit(tx, {
      action,
      entityType: 'STUDENT_HOLD',
      entityId: hold.id,
      oldValue: auditValue(current),
      newValue: auditValue(hold),
      req,
    });
    return hold;
  }, DEFAULT_TX_OPTIONS);

  return toHoldView(updated);
}

export async function updateHold(
  user: AuthenticatedUser,
  holdId: string,
  input: UpdateHoldInput,
  req: Request,
): Promise<HoldView> {
  const hold = await findOwnOpenHold(user, holdId);
  assertHoldAmountAllowed(hold.serviceUnit.isDormitory, input.amountEtb);
  return changeOpenHold(hold, input, 'STUDENT_HOLD_UPDATED', req);
}

export async function resolveHold(
  user: AuthenticatedUser,
  holdId: string,
  input: ResolveHoldInput,
  req: Request,
): Promise<HoldView> {
  const hold = await findOwnOpenHold(user, holdId);
  return changeOpenHold(
    hold,
    {
      isResolved: true,
      resolvedAt: new Date(),
      resolvedById: user.id,
      resolutionNote: input.resolutionNote || null,
    },
    'STUDENT_HOLD_RESOLVED',
    req,
  );
}
