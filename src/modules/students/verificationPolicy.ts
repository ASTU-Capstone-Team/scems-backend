import type { VerificationStatus } from '@prisma/client';
import { AppError } from '../../middleware/errorHandler.js';

export interface VerificationPolicyInput {
  verificationStatus: VerificationStatus;
  linkedStudentId: string | null;
  verificationDeadlineAt: Date | null;
  verificationAttempts: number;
  lastVerificationAttemptAt: Date | null;
  cooldownSeconds: number;
  maxAttempts: number;
  hasInFlightAttempt: boolean;
  now?: Date;
}

/**
 * Pure guard enforcing 72h deadline, retry cooldown, max attempt cap,
 * and single active verification job per pending student.
 */
export function assertCanSubmitVerification(input: VerificationPolicyInput): void {
  const now = input.now ?? new Date();

  if (input.verificationStatus === 'VERIFIED' || input.linkedStudentId) {
    throw new AppError(
      409,
      'IDENTITY_ALREADY_LINKED',
      'Your account is already verified and linked to a Student ID',
    );
  }

  if (
    input.verificationStatus === 'EXPIRED' ||
    (input.verificationDeadlineAt && input.verificationDeadlineAt <= now)
  ) {
    throw new AppError(
      403,
      'VERIFICATION_EXPIRED',
      'Your 72-hour verification window has expired. Please register again.',
    );
  }

  if (input.hasInFlightAttempt || input.verificationStatus === 'VERIFYING') {
    throw new AppError(
      409,
      'VERIFICATION_IN_PROGRESS',
      'A verification check is already running for your account. Please wait for it to finish.',
    );
  }

  if (input.verificationAttempts >= input.maxAttempts) {
    throw new AppError(
      429,
      'VERIFICATION_MAX_ATTEMPTS',
      `Maximum verification attempts (${input.maxAttempts}) reached. Please contact the Registrar for assistance.`,
    );
  }

  if (input.cooldownSeconds > 0 && input.lastVerificationAttemptAt) {
    const elapsedMs = now.getTime() - input.lastVerificationAttemptAt.getTime();
    const requiredMs = input.cooldownSeconds * 1000;
    if (elapsedMs < requiredMs) {
      const waitSeconds = Math.ceil((requiredMs - elapsedMs) / 1000);
      throw new AppError(
        429,
        'VERIFICATION_COOLDOWN',
        `Please wait ${waitSeconds} second(s) before retrying verification.`,
      );
    }
  }
}

export function computeCooldownRemainingSeconds(
  lastAttemptAt: Date | null,
  cooldownSeconds: number,
  now: Date = new Date(),
): number {
  if (!lastAttemptAt || cooldownSeconds <= 0) return 0;
  const elapsedMs = now.getTime() - lastAttemptAt.getTime();
  const remainingMs = cooldownSeconds * 1000 - elapsedMs;
  return remainingMs > 0 ? Math.ceil(remainingMs / 1000) : 0;
}
