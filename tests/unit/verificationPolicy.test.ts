import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  assertCanSubmitVerification,
  computeCooldownRemainingSeconds,
} from '../../src/modules/students/verificationPolicy.js';

const now = new Date('2026-12-27T12:00:00Z');
const futureDeadline = new Date('2026-12-30T12:00:00Z');
const pastDeadline = new Date('2026-12-27T11:59:00Z');

describe('verificationPolicy', () => {
  it('allows valid pending and failed retries outside cooldown', () => {
    assert.doesNotThrow(() =>
      assertCanSubmitVerification({
        verificationStatus: 'PENDING_VERIFICATION',
        linkedStudentId: null,
        verificationDeadlineAt: futureDeadline,
        verificationAttempts: 0,
        lastVerificationAttemptAt: null,
        cooldownSeconds: 30,
        maxAttempts: 10,
        hasInFlightAttempt: false,
        now,
      }),
    );

    assert.doesNotThrow(() =>
      assertCanSubmitVerification({
        verificationStatus: 'FAILED',
        linkedStudentId: null,
        verificationDeadlineAt: futureDeadline,
        verificationAttempts: 3,
        lastVerificationAttemptAt: new Date(now.getTime() - 60_000),
        cooldownSeconds: 30,
        maxAttempts: 10,
        hasInFlightAttempt: false,
        now,
      }),
    );
  });

  it('blocks already verified, expired, in-flight, maxed out, and cooldown attempts', () => {
    assert.throws(
      () =>
        assertCanSubmitVerification({
          verificationStatus: 'VERIFIED',
          linkedStudentId: 'stu-1',
          verificationDeadlineAt: null,
          verificationAttempts: 1,
          lastVerificationAttemptAt: null,
          cooldownSeconds: 30,
          maxAttempts: 10,
          hasInFlightAttempt: false,
          now,
        }),
      /already verified/,
    );

    assert.throws(
      () =>
        assertCanSubmitVerification({
          verificationStatus: 'PENDING_VERIFICATION',
          linkedStudentId: null,
          verificationDeadlineAt: pastDeadline,
          verificationAttempts: 0,
          lastVerificationAttemptAt: null,
          cooldownSeconds: 30,
          maxAttempts: 10,
          hasInFlightAttempt: false,
          now,
        }),
      /72-hour verification window has expired/,
    );

    assert.throws(
      () =>
        assertCanSubmitVerification({
          verificationStatus: 'VERIFYING',
          linkedStudentId: null,
          verificationDeadlineAt: futureDeadline,
          verificationAttempts: 1,
          lastVerificationAttemptAt: now,
          cooldownSeconds: 30,
          maxAttempts: 10,
          hasInFlightAttempt: true,
          now,
        }),
      /already running/,
    );

    assert.throws(
      () =>
        assertCanSubmitVerification({
          verificationStatus: 'FAILED',
          linkedStudentId: null,
          verificationDeadlineAt: futureDeadline,
          verificationAttempts: 10,
          lastVerificationAttemptAt: new Date(now.getTime() - 60_000),
          cooldownSeconds: 30,
          maxAttempts: 10,
          hasInFlightAttempt: false,
          now,
        }),
      /Maximum verification attempts/,
    );

    assert.throws(
      () =>
        assertCanSubmitVerification({
          verificationStatus: 'FAILED',
          linkedStudentId: null,
          verificationDeadlineAt: futureDeadline,
          verificationAttempts: 1,
          lastVerificationAttemptAt: new Date(now.getTime() - 10_000),
          cooldownSeconds: 30,
          maxAttempts: 10,
          hasInFlightAttempt: false,
          now,
        }),
      /Please wait 20 second/,
    );

    assert.equal(computeCooldownRemainingSeconds(new Date(now.getTime() - 10_000), 30, now), 20);
    assert.equal(computeCooldownRemainingSeconds(new Date(now.getTime() - 40_000), 30, now), 0);
  });
});
