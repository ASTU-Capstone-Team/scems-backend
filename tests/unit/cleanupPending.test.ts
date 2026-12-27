import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildExpiredPendingStudentWhere } from '../../src/jobs/cleanupPendingStudents.service.js';

describe('buildExpiredPendingStudentWhere', () => {
  it('strictly restricts cleanup to unlinked pending STUDENT accounts past deadline', () => {
    const now = new Date('2026-12-27T22:00:00Z');
    const where = buildExpiredPendingStudentWhere(now);

    assert.equal(where.role, 'STUDENT');
    assert.equal(where.linkedStudentId, null);
    assert.deepEqual(where.verificationStatus, {
      in: ['PENDING_VERIFICATION', 'FAILED', 'EXPIRED'],
    });
    assert.deepEqual(where.verificationDeadlineAt, { lte: now });
  });
});
