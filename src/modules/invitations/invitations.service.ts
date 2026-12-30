import type { Prisma } from '@prisma/client';
import { hashPassword } from 'better-auth/crypto';
import type { Request } from 'express';
import { DEFAULT_TX_OPTIONS, prisma } from '../../config/db.js';
import { env } from '../../config/env.js';
import { enqueueNotification } from '../../integrations/notifications/outbox.service.js';
import { AppError } from '../../middleware/errorHandler.js';
import type { AuthenticatedUser } from '../../types/express.js';
import { generateOpaqueToken, hashToken } from '../../utils/crypto.js';
import { buildPaginationMeta, resolvePagination } from '../../utils/pagination.js';
import { isPrismaUniqueError } from '../../utils/prismaErrors.js';
import { recordAudit } from '../audit/audit.service.js';
import { canManageInvitationScope, validateInvitationTargetPolicy } from './invitations.policy.js';
import type {
  AcceptInvitationInput,
  CreateInvitationInput,
  ListInvitationsQuery,
  ReplaceInvitationInput,
} from './invitations.validation.js';

export const INVITATION_TTL_HOURS = 72;

function buildExpiryDate(): Date {
  return new Date(Date.now() + INVITATION_TTL_HOURS * 60 * 60 * 1000);
}

function buildInviteUrl(rawToken: string): string {
  return `${env.FRONTEND_URL.replace(/\/$/, '')}/invite/${encodeURIComponent(rawToken)}`;
}

const invitationPublicSelect = {
  id: true,
  email: true,
  role: true,
  status: true,
  expiresAt: true,
  acceptedAt: true,
  revokedAt: true,
  serviceUnitId: true,
  deptId: true,
  collegeId: true,
  entityId: true,
  createdAt: true,
  updatedAt: true,
  serviceUnit: { select: { id: true, code: true, name: true, isDormitory: true } },
  department: { select: { id: true, code: true, name: true } },
  college: { select: { id: true, code: true, name: true } },
  entity: { select: { id: true, name: true, ownerType: true, deptId: true, collegeId: true } },
  invitedBy: { select: { id: true, name: true, email: true, role: true } },
} satisfies Prisma.InvitationSelect;

export async function listInvitations(actor: AuthenticatedUser, query: ListInvitationsQuery) {
  const { page, pageSize, skip, take } = resolvePagination(query.page, query.pageSize);
  const where: Prisma.InvitationWhereInput = {
    ...(query.status ? { status: query.status } : {}),
    ...(query.role ? { role: query.role } : {}),
  };

  if (actor.role === 'DEPT_HEAD') {
    where.role = 'ENTITY_VALIDATOR';
    where.entity = { ownerType: 'DEPARTMENT', deptId: actor.deptId ?? '__none__' };
  } else if (actor.role === 'COLLEGE_DEAN') {
    where.role = 'ENTITY_VALIDATOR';
    where.entity = { ownerType: 'COLLEGE', collegeId: actor.collegeId ?? '__none__' };
  }

  const [items, total] = await Promise.all([
    prisma.invitation.findMany({
      where,
      select: invitationPublicSelect,
      orderBy: { createdAt: 'desc' },
      skip,
      take,
    }),
    prisma.invitation.count({ where }),
  ]);

  return {
    items,
    meta: buildPaginationMeta(page, pageSize, total),
  };
}

export async function createInvitation(
  actor: AuthenticatedUser,
  input: CreateInvitationInput,
  req: Request,
) {
  validateInvitationTargetPolicy(actor, input);
  const normalizedEmail = input.email.trim().toLowerCase();

  // Validate target scope existence and strict BR-12 ownership rules
  if (input.serviceUnitId) {
    const unit = await prisma.serviceUnit.findUnique({
      where: { id: input.serviceUnitId },
      select: { id: true, isDormitory: true, isActive: true },
    });
    if (!unit || !unit.isActive) {
      throw new AppError(404, 'SERVICE_UNIT_NOT_FOUND', 'Active service unit not found');
    }
    if (input.role === 'DORMITORY_OFFICER' && !unit.isDormitory) {
      throw new AppError(
        400,
        'INVALID_SERVICE_UNIT',
        'DORMITORY_OFFICER must be assigned to a dormitory unit',
      );
    }
  }

  if (input.deptId) {
    const dept = await prisma.department.findUnique({
      where: { id: input.deptId },
      select: { id: true, isActive: true },
    });
    if (!dept || !dept.isActive) {
      throw new AppError(404, 'DEPARTMENT_NOT_FOUND', 'Active department not found');
    }
  }

  if (input.collegeId) {
    const college = await prisma.college.findUnique({
      where: { id: input.collegeId },
      select: { id: true, isActive: true },
    });
    if (!college || !college.isActive) {
      throw new AppError(404, 'COLLEGE_NOT_FOUND', 'Active college not found');
    }
  }

  if (input.entityId) {
    const entity = await prisma.clearanceEntity.findUnique({
      where: { id: input.entityId },
      select: { id: true, ownerType: true, deptId: true, collegeId: true, isActive: true },
    });
    if (!entity || !entity.isActive) {
      throw new AppError(404, 'ENTITY_NOT_FOUND', 'Active clearance entity not found');
    }

    if (
      actor.role === 'DEPT_HEAD' &&
      (entity.ownerType !== 'DEPARTMENT' || entity.deptId !== actor.deptId)
    ) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'You can only invite validators for entities inside your own department',
      );
    }

    if (
      actor.role === 'COLLEGE_DEAN' &&
      (entity.ownerType !== 'COLLEGE' || entity.collegeId !== actor.collegeId)
    ) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'You can only invite validators for entities inside your own college',
      );
    }

    // BR-12: Strictly 1 active validator per entity
    const activeValidator = await prisma.user.findFirst({
      where: { entityId: entity.id, isActive: true },
      select: { id: true },
    });
    if (activeValidator) {
      throw new AppError(
        409,
        'ENTITY_ALREADY_HAS_VALIDATOR',
        'This entity already has an active validator assigned',
      );
    }
  }

  // Prevent inviting an email that already belongs to an account (BR-12 / uniqueness)
  const existingUser = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    select: { id: true, role: true },
  });
  if (existingUser) {
    throw new AppError(
      409,
      'EMAIL_ALREADY_REGISTERED',
      'This email address is already registered to an existing account',
    );
  }

  const { rawToken, tokenHash } = generateOpaqueToken();
  const expiresAt = buildExpiryDate();
  const inviteUrl = buildInviteUrl(rawToken);

  try {
    return await prisma.$transaction(async (tx) => {
      const invitation = await tx.invitation.create({
        data: {
          email: normalizedEmail,
          role: input.role,
          tokenHash,
          status: 'PENDING',
          expiresAt,
          invitedById: actor.id,
          serviceUnitId: input.serviceUnitId ?? null,
          deptId: input.deptId ?? null,
          collegeId: input.collegeId ?? null,
          entityId: input.entityId ?? null,
        },
        select: invitationPublicSelect,
      });

      await enqueueNotification(tx, {
        recipientEmail: normalizedEmail,
        eventType: 'INVITATION_SENT',
        subject: `ASTU SCEMS — Staff Invitation (${input.role})`,
        payload: {
          message: `You have been invited to join ASTU SCEMS as ${input.role}. Accept within ${INVITATION_TTL_HOURS} hours: ${inviteUrl}`,
          inviteUrl,
          role: input.role,
          expiresAt: expiresAt.toISOString(),
        },
      });

      await recordAudit(tx, {
        actorId: actor.id,
        actorRole: actor.role,
        action: 'INVITATION_CREATED',
        entityType: 'INVITATION',
        entityId: invitation.id,
        newValue: {
          email: normalizedEmail,
          role: input.role,
          serviceUnitId: invitation.serviceUnitId,
          deptId: invitation.deptId,
          collegeId: invitation.collegeId,
          entityId: invitation.entityId,
          expiresAt: expiresAt.toISOString(),
        },
        req,
      });

      return invitation;
    }, DEFAULT_TX_OPTIONS);
  } catch (err) {
    if (isPrismaUniqueError(err)) {
      throw new AppError(
        409,
        'INVITATION_CONFLICT',
        'A pending invitation already exists for this email or entity',
      );
    }
    throw err;
  }
}

export async function previewInvitationToken(rawToken: string) {
  const tokenHash = hashToken(rawToken);
  const invitation = await prisma.invitation.findUnique({
    where: { tokenHash },
    select: invitationPublicSelect,
  });

  if (!invitation) {
    throw new AppError(404, 'INVALID_INVITATION', 'Invitation link is invalid');
  }

  if (invitation.status !== 'PENDING') {
    throw new AppError(
      410,
      'INVITATION_UNAVAILABLE',
      `This invitation is no longer active (status: ${invitation.status})`,
    );
  }

  if (invitation.expiresAt <= new Date()) {
    throw new AppError(410, 'INVITATION_EXPIRED', 'This invitation link has expired');
  }

  return invitation;
}

export async function acceptInvitation(input: AcceptInvitationInput, req: Request) {
  const tokenHash = hashToken(input.token);
  const passwordHash = await hashPassword(input.password);
  const now = new Date();

  try {
    return await prisma.$transaction(async (tx) => {
      const invitation = await tx.invitation.findUnique({
        where: { tokenHash },
        include: { entity: { select: { id: true, isActive: true } } },
      });

      if (!invitation) {
        throw new AppError(404, 'INVALID_INVITATION', 'Invitation link is invalid');
      }

      if (invitation.status !== 'PENDING') {
        throw new AppError(
          410,
          'INVITATION_UNAVAILABLE',
          `This invitation has already been ${invitation.status.toLowerCase()}`,
        );
      }

      if (invitation.expiresAt <= now) {
        await tx.invitation.update({
          where: { id: invitation.id },
          data: { status: 'EXPIRED' },
        });
        throw new AppError(410, 'INVITATION_EXPIRED', 'This invitation link has expired');
      }

      if (invitation.entityId && (!invitation.entity || !invitation.entity.isActive)) {
        throw new AppError(
          409,
          'ENTITY_DEACTIVATED',
          'The assigned entity is no longer active; contact your Head/Dean',
        );
      }

      // Single-use claim check inside transaction prevents concurrent double-accept
      const claim = await tx.invitation.updateMany({
        where: { id: invitation.id, status: 'PENDING' },
        data: { status: 'ACCEPTED', acceptedAt: now },
      });
      if (claim.count !== 1) {
        throw new AppError(410, 'INVITATION_UNAVAILABLE', 'This invitation has already been used');
      }

      const user = await tx.user.create({
        data: {
          email: invitation.email,
          name: input.name.trim(),
          emailVerified: true,
          phone: input.phone?.trim() || null,
          officeLocation: input.officeLocation?.trim() || null,
          role: invitation.role,
          isActive: true,
          verificationStatus: 'VERIFIED',
          verificationDeadlineAt: null,
          verifiedAt: now,
          serviceUnitId: invitation.serviceUnitId,
          deptId: invitation.deptId,
          collegeId: invitation.collegeId,
          entityId: invitation.entityId,
        },
        select: {
          id: true,
          email: true,
          name: true,
          phone: true,
          officeLocation: true,
          role: true,
          serviceUnitId: true,
          deptId: true,
          collegeId: true,
          entityId: true,
        },
      });

      await tx.account.create({
        data: {
          providerId: 'credential',
          accountId: user.id,
          userId: user.id,
          password: passwordHash,
        },
      });

      await tx.invitation.update({
        where: { id: invitation.id },
        data: { acceptedUserId: user.id },
      });

      await recordAudit(tx, {
        actorId: user.id,
        actorRole: user.role,
        action: 'INVITATION_ACCEPTED',
        entityType: 'INVITATION',
        entityId: invitation.id,
        newValue: {
          acceptedUserId: user.id,
          email: user.email,
          role: user.role,
          entityId: user.entityId,
        },
        req,
      });

      return user;
    }, DEFAULT_TX_OPTIONS);
  } catch (err) {
    if (isPrismaUniqueError(err)) {
      throw new AppError(
        409,
        'ACCOUNT_CONFLICT',
        'This email or entity validator assignment is already in use',
      );
    }
    throw err;
  }
}

async function loadManageablePendingInvitation(actor: AuthenticatedUser, id: string) {
  const invitation = await prisma.invitation.findUnique({
    where: { id },
    include: { entity: { select: { ownerType: true, deptId: true, collegeId: true } } },
  });

  if (!invitation) {
    throw new AppError(404, 'INVITATION_NOT_FOUND', 'Invitation not found');
  }

  if (!canManageInvitationScope(actor, invitation)) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to manage this invitation');
  }

  if (invitation.status !== 'PENDING') {
    throw new AppError(
      409,
      'INVITATION_NOT_PENDING',
      `Only PENDING invitations can be modified (current status: ${invitation.status})`,
    );
  }

  return invitation;
}

export async function resendInvitation(actor: AuthenticatedUser, id: string, req: Request) {
  const invitation = await loadManageablePendingInvitation(actor, id);
  const { rawToken, tokenHash } = generateOpaqueToken();
  const expiresAt = buildExpiryDate();
  const inviteUrl = buildInviteUrl(rawToken);

  return prisma.$transaction(async (tx) => {
    const updated = await tx.invitation.update({
      where: { id: invitation.id },
      data: { tokenHash, expiresAt },
      select: invitationPublicSelect,
    });

    await enqueueNotification(tx, {
      recipientEmail: invitation.email,
      eventType: 'INVITATION_RESENT',
      subject: `ASTU SCEMS — Staff Invitation Reminder (${invitation.role})`,
      payload: {
        message: `A new ASTU SCEMS invitation link has been issued (previous links are now invalid). Accept within ${INVITATION_TTL_HOURS} hours: ${inviteUrl}`,
        inviteUrl,
        role: invitation.role,
        expiresAt: expiresAt.toISOString(),
      },
    });

    await recordAudit(tx, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'INVITATION_RESENT',
      entityType: 'INVITATION',
      entityId: invitation.id,
      newValue: { email: invitation.email, expiresAt: expiresAt.toISOString() },
      req,
    });

    return updated;
  }, DEFAULT_TX_OPTIONS);
}

export async function revokeInvitation(actor: AuthenticatedUser, id: string, req: Request) {
  const invitation = await loadManageablePendingInvitation(actor, id);
  const now = new Date();

  return prisma.$transaction(async (tx) => {
    const updated = await tx.invitation.update({
      where: { id: invitation.id },
      data: { status: 'REVOKED', revokedAt: now },
      select: invitationPublicSelect,
    });

    await recordAudit(tx, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'INVITATION_REVOKED',
      entityType: 'INVITATION',
      entityId: invitation.id,
      oldValue: { status: 'PENDING' },
      newValue: { status: 'REVOKED', revokedAt: now.toISOString() },
      req,
    });

    return updated;
  }, DEFAULT_TX_OPTIONS);
}

export async function replaceInvitationEmail(
  actor: AuthenticatedUser,
  id: string,
  input: ReplaceInvitationInput,
  req: Request,
) {
  const invitation = await loadManageablePendingInvitation(actor, id);
  const newEmail = input.email.trim().toLowerCase();

  const existingUser = await prisma.user.findUnique({
    where: { email: newEmail },
    select: { id: true },
  });
  if (existingUser) {
    throw new AppError(
      409,
      'EMAIL_ALREADY_REGISTERED',
      'This email address is already registered to an existing account',
    );
  }

  const { rawToken, tokenHash } = generateOpaqueToken();
  const expiresAt = buildExpiryDate();
  const inviteUrl = buildInviteUrl(rawToken);

  try {
    return await prisma.$transaction(async (tx) => {
      const updated = await tx.invitation.update({
        where: { id: invitation.id },
        data: { email: newEmail, tokenHash, expiresAt },
        select: invitationPublicSelect,
      });

      await enqueueNotification(tx, {
        recipientEmail: newEmail,
        eventType: 'INVITATION_SENT',
        subject: `ASTU SCEMS — Staff Invitation (${invitation.role})`,
        payload: {
          message: `You have been invited to join ASTU SCEMS as ${invitation.role}. Accept within ${INVITATION_TTL_HOURS} hours: ${inviteUrl}`,
          inviteUrl,
          role: invitation.role,
          expiresAt: expiresAt.toISOString(),
        },
      });

      await recordAudit(tx, {
        actorId: actor.id,
        actorRole: actor.role,
        action: 'INVITATION_REPLACED',
        entityType: 'INVITATION',
        entityId: invitation.id,
        oldValue: { email: invitation.email },
        newValue: { email: newEmail, expiresAt: expiresAt.toISOString() },
        req,
      });

      return updated;
    }, DEFAULT_TX_OPTIONS);
  } catch (err) {
    if (isPrismaUniqueError(err)) {
      throw new AppError(
        409,
        'INVITATION_CONFLICT',
        'A pending invitation already exists for this email address',
      );
    }
    throw err;
  }
}
