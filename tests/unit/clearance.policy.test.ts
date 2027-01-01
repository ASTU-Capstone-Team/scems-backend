import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  allowedAcademicTerms,
  assertAcademicTerm,
  assertEligible,
  buildStageOneSteps,
} from '../../src/modules/clearance/clearance.policy.js';
import { createClearanceRequestSchema } from '../../src/modules/clearance/clearance.validation.js';

const notEligible = { code: 'CLEARANCE_NOT_ELIGIBLE', statusCode: 409 };

describe('clearance eligibility (BR-01)', () => {
  it('opens graduation only to GRADUATING students', () => {
    assert.doesNotThrow(() => assertEligible('GRADUATION', 'GRADUATING'));
    assert.throws(() => assertEligible('GRADUATION', 'ACTIVE'), notEligible);
  });

  it('allows dismissed students to withdraw or replace an ID but not to do annual clearance', () => {
    assert.doesNotThrow(() => assertEligible('WITHDRAWAL', 'DISMISSED'));
    assert.doesNotThrow(() => assertEligible('LOST_ID', 'DISMISSED'));
    assert.throws(() => assertEligible('ANNUAL', 'DISMISSED'), notEligible);
  });

  it('rejects students who already left the university', () => {
    for (const type of ['GRADUATION', 'WITHDRAWAL', 'ANNUAL', 'LOST_ID'] as const) {
      assert.throws(() => assertEligible(type, 'WITHDRAWN'), notEligible);
      assert.throws(() => assertEligible(type, 'CLEARED_GRADUATED'), notEligible);
    }
  });
});

describe('academic terms', () => {
  it('advances the academic year in September', () => {
    assert.equal(allowedAcademicTerms(new Date('2026-08-31T00:00:00Z'), 9)[0], '2025-2026-S1');
    assert.equal(allowedAcademicTerms(new Date('2026-09-01T00:00:00Z'), 9)[0], '2026-2027-S1');
  });

  it('rejects terms outside the current and previous academic year', () => {
    const now = new Date('2026-12-30T00:00:00Z');
    assert.doesNotThrow(() => assertAcademicTerm('2025-2026-S2', now, 9));
    assert.throws(() => assertAcademicTerm('2030-2031-S1', now, 9), {
      code: 'INVALID_ACADEMIC_TERM',
    });
  });
});

describe('Stage 1 step generation (BR-06)', () => {
  it('creates parallel pending steps in display order and marks the dormitory step', () => {
    const steps = buildStageOneSteps([
      { id: 'dorm', isDormitory: true, displayOrder: 4 },
      { id: 'library', isDormitory: false, displayOrder: 1 },
    ]);

    assert.deepEqual(steps, [
      { serviceUnitId: 'library', stageType: 'SERVICE', stageOrder: 1, status: 'PENDING' },
      { serviceUnitId: 'dorm', stageType: 'DORMITORY', stageOrder: 1, status: 'PENDING' },
    ]);
  });

  it('refuses to create a request that no unit could ever clear', () => {
    assert.throws(() => buildStageOneSteps([]), { code: 'ROUTING_NOT_CONFIGURED' });
  });
});

describe('create request payload', () => {
  it('trims remarks and drops blank ones', () => {
    const parsed = createClearanceRequestSchema.parse({
      clearanceType: 'ANNUAL',
      academicTerm: '2026-2027-S1',
      remarks: '   ',
    });
    assert.equal(parsed.remarks, undefined);
  });

  it('rejects unknown types and malformed terms', () => {
    assert.equal(
      createClearanceRequestSchema.safeParse({ clearanceType: 'OTHER', academicTerm: '2026' })
        .success,
      false,
    );
  });
});
