import type { NotificationChannel, Prisma, PrismaClient } from '@prisma/client';
import { prisma as defaultPrisma } from '../../config/db.js';
import type { NotificationAdapter } from './notification.interface.js';
import { notificationAdapter as defaultAdapter } from './devConsoleEmail.service.js';

export interface EnqueueNotificationInput {
  recipientUserId?: string | null;
  recipientEmail: string;
  channel?: NotificationChannel;
  eventType: string;
  subject: string;
  payload: Prisma.InputJsonValue;
}

const MAX_ATTEMPTS = 5;

/**
 * Writes an outbound notification row inside the caller's DB transaction
 * so email provider outages never roll back clearance workflow actions.
 */
export async function enqueueNotification(
  client: Prisma.TransactionClient | PrismaClient,
  input: EnqueueNotificationInput,
) {
  return client.notification.create({
    data: {
      recipientUserId: input.recipientUserId ?? null,
      recipientEmail: input.recipientEmail.trim().toLowerCase(),
      channel: input.channel ?? 'EMAIL',
      eventType: input.eventType,
      subject: input.subject,
      payloadJson: input.payload,
      status: 'QUEUED',
      attempts: 0,
      nextRetryAt: new Date(),
    },
  });
}

function buildPlainBody(subject: string, payload: unknown): string {
  if (payload && typeof payload === 'object' && 'message' in payload) {
    const message = (payload as { message?: unknown }).message;
    if (typeof message === 'string') return message;
  }
  return subject;
}

/**
 * Processes a batch of queued EMAIL notifications with exponential retry backoff.
 */
export async function processNotificationOutbox(
  options: {
    batchSize?: number;
    db?: PrismaClient;
    adapter?: NotificationAdapter;
  } = {},
): Promise<{ sent: number; failed: number }> {
  const db = options.db ?? defaultPrisma;
  const adapter = options.adapter ?? defaultAdapter;
  const batchSize = options.batchSize ?? 20;
  const now = new Date();

  const queued = await db.notification.findMany({
    where: {
      status: 'QUEUED',
      channel: 'EMAIL',
      attempts: { lt: MAX_ATTEMPTS },
      OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now } }],
    },
    orderBy: { createdAt: 'asc' },
    take: batchSize,
  });

  let sent = 0;
  let failed = 0;

  for (const item of queued) {
    const nextAttempts = item.attempts + 1;
    try {
      const text = buildPlainBody(item.subject, item.payloadJson);
      await adapter.sendEmail({
        to: item.recipientEmail,
        subject: item.subject,
        text,
        html: `<p>${text.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`,
      });

      await db.notification.update({
        where: { id: item.id },
        data: {
          status: 'SENT',
          attempts: nextAttempts,
          sentAt: new Date(),
          lastError: null,
        },
      });
      sent += 1;
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Unknown delivery error';
      const exhausted = nextAttempts >= MAX_ATTEMPTS;
      const backoffMs = Math.min(60_000 * 2 ** (nextAttempts - 1), 30 * 60_000);

      await db.notification.update({
        where: { id: item.id },
        data: {
          status: exhausted ? 'FAILED' : 'QUEUED',
          attempts: nextAttempts,
          lastError: errorMessage,
          nextRetryAt: exhausted ? null : new Date(Date.now() + backoffMs),
        },
      });
      failed += 1;
    }
  }

  return { sent, failed };
}
