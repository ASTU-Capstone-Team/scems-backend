import type { Prisma, PrismaClient, Role } from '@prisma/client';
import type { Request } from 'express';

export interface RecordAuditInput {
  actorId?: string | null;
  actorRole?: Role | null;
  action: string;
  entityType: string;
  entityId: string;
  oldValue?: Prisma.InputJsonValue | null;
  newValue?: Prisma.InputJsonValue | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  req?: Request;
}

/**
 * Appends an immutable audit entry (DR-03 / FR-SYS-02).
 * Call inside the same Prisma transaction as the state-changing mutation whenever possible.
 */
export async function recordAudit(
  client: Prisma.TransactionClient | PrismaClient,
  input: RecordAuditInput,
) {
  const actorId = input.actorId !== undefined ? input.actorId : (input.req?.user?.id ?? null);
  const actorRole =
    input.actorRole !== undefined ? input.actorRole : (input.req?.user?.role ?? null);
  const ipAddress = input.ipAddress !== undefined ? input.ipAddress : (input.req?.ip ?? null);
  const userAgent =
    input.userAgent !== undefined ? input.userAgent : (input.req?.get('user-agent') ?? null);

  return client.auditLog.create({
    data: {
      actorId,
      actorRole,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      ...(input.oldValue !== undefined && input.oldValue !== null
        ? { oldValueJson: input.oldValue }
        : {}),
      ...(input.newValue !== undefined && input.newValue !== null
        ? { newValueJson: input.newValue }
        : {}),
      ipAddress,
      userAgent,
    },
  });
}
