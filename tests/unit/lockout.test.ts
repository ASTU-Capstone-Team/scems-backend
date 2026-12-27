import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  computeNextLockoutState,
  LOCKOUT_DURATION_MS,
  MAX_FAILED_LOGIN_ATTEMPTS,
} from '../../src/modules/auth/lockout.service.js';

describe('account lockout logic (FR-AUTH-05)', () => {
  it('increments attempts 1..4 without locking', () => {
    const now = new Date('2026-12-27T12:00:00Z');
    for (let current = 0; current < MAX_FAILED_LOGIN_ATTEMPTS - 1; current += 1) {
      const next = computeNextLockoutState(current, now);
      assert.equal(next.failedLoginAttempts, current + 1);
      assert.equal(next.lockedUntil, null);
      assert.equal(next.justLocked, false);
    }
  });

  it('locks the account for 15 minutes on the 5th consecutive failed attempt', () => {
    const now = new Date('2026-12-27T12:00:00Z');
    const next = computeNextLockoutState(MAX_FAILED_LOGIN_ATTEMPTS - 1, now);

    assert.equal(next.failedLoginAttempts, MAX_FAILED_LOGIN_ATTEMPTS);
    assert.equal(next.justLocked, true);
    assert.ok(next.lockedUntil instanceof Date);
    assert.equal(next.lockedUntil.getTime() - now.getTime(), LOCKOUT_DURATION_MS);
  });
});
