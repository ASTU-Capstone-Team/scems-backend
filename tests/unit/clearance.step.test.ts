import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { rejectStepSchema } from '../../src/modules/clearance/officer.validation.js';
import {
  assertCanApprove,
  assertStepPending,
  assertValidRejection,
  isStageOneComplete,
} from '../../src/modules/clearance/step.policy.js';
import { resubmitStepSchema } from '../../src/modules/clearance/clearance.validation.js';
import { assertHoldAmountAllowed } from '../../src/modules/holds/holds.policy.js';
import { createHoldSchema, updateHoldSchema } from '../../src/modules/holds/holds.validation.js';

const clear = {
  status: 'PENDING',
  openHoldCount: 0,
  isDormitory: false,
  proctorPaperVerified: false,
} as const;

describe('approving a step', () => {
  it('approves a pending step with no holds', () => {
    assert.doesNotThrow(() => assertCanApprove(clear));
  });

  it('blocks while a hold is open (BR-07)', () => {
    assert.throws(() => assertCanApprove({ ...clear, openHoldCount: 1 }), {
      code: 'OPEN_HOLDS',
      statusCode: 409,
    });
  });

  it('needs the proctor paper for the dormitory only (FR-OFF-05)', () => {
    assert.throws(() => assertCanApprove({ ...clear, isDormitory: true }), {
      code: 'PROCTOR_PAPER_REQUIRED',
    });
    assert.doesNotThrow(() =>
      assertCanApprove({ ...clear, isDormitory: true, proctorPaperVerified: true }),
    );
  });

  it('allows direct re-approval of a rejected step, with the same guards', () => {
    assert.doesNotThrow(() => assertCanApprove({ ...clear, status: 'REJECTED' }));
    assert.throws(() => assertCanApprove({ ...clear, status: 'REJECTED', openHoldCount: 1 }), {
      code: 'OPEN_HOLDS',
    });
  });

  it('refuses locked and already approved steps', () => {
    for (const status of ['LOCKED', 'APPROVED'] as const) {
      assert.throws(() => assertCanApprove({ ...clear, status }), { code: 'INVALID_STEP_STATE' });
    }
  });
});

describe('rejecting a step (BR-09)', () => {
  const own = { serviceUnitId: 'library', requiresNote: false, isActive: true };
  const other = { serviceUnitId: null, requiresNote: true, isActive: true };
  const base = { serviceUnitId: 'library', reason: null };

  it('accepts a unit reason alone or a written reason alone', () => {
    assert.doesNotThrow(() => assertValidRejection({ ...base, reasonId: 'r', reason: own }));
    assert.doesNotThrow(() => assertValidRejection({ ...base, comment: 'Book missing' }));
  });

  it('requires something to be said', () => {
    assert.throws(() => assertValidRejection(base), { code: 'REJECTION_REASON_REQUIRED' });
    assert.throws(() => assertValidRejection({ ...base, reasonId: 'r', reason: other }), {
      code: 'REJECTION_NOTE_REQUIRED',
    });
  });

  it('refuses a reason that is missing, inactive or from another unit', () => {
    for (const reason of [null, { ...own, isActive: false }, { ...own, serviceUnitId: 'clinic' }]) {
      assert.throws(() => assertValidRejection({ ...base, reasonId: 'r', reason }), {
        code: 'INVALID_REJECTION_REASON',
      });
    }
  });

  it('treats a blank comment as no comment', () => {
    assert.equal(rejectStepSchema.parse({ comment: '   ' }).comment, undefined);
  });
});

describe('holds', () => {
  it('refuses cash on dormitory holds (BR-08)', () => {
    assert.throws(() => assertHoldAmountAllowed(true, 50), { code: 'DORM_CASH_NOT_ALLOWED' });
    assert.doesNotThrow(() => assertHoldAmountAllowed(true, undefined));
    assert.doesNotThrow(() => assertHoldAmountAllowed(false, 50));
  });

  it('validates amounts and requires a change on update', () => {
    const hold = { studentId: 'UGR/10001/14', reason: 'Overdue book' };
    assert.equal(createHoldSchema.safeParse({ ...hold, amountEtb: 12.5 }).success, true);
    assert.equal(createHoldSchema.safeParse({ ...hold, amountEtb: -1 }).success, false);
    assert.equal(createHoldSchema.safeParse({ ...hold, amountEtb: 1.001 }).success, false);
    assert.equal(updateHoldSchema.safeParse({}).success, false);
  });
});

describe('recovery', () => {
  it('only rejects pending steps', () => {
    assert.throws(() => assertStepPending('REJECTED'), { code: 'INVALID_STEP_STATE' });
  });

  it('keeps the re-submit note optional', () => {
    assert.equal(resubmitStepSchema.parse(undefined).note, undefined);
    assert.equal(resubmitStepSchema.parse({ note: '  ' }).note, undefined);
  });
});

describe('Stage 1 gate (BR-02)', () => {
  const approved = { stageType: 'SERVICE', status: 'APPROVED' } as const;

  it('opens only when every service and dormitory step is approved', () => {
    assert.equal(isStageOneComplete([approved, { ...approved, stageType: 'DORMITORY' }]), true);
    assert.equal(isStageOneComplete([approved, { ...approved, status: 'PENDING' }]), false);
    assert.equal(isStageOneComplete([approved, { ...approved, status: 'REJECTED' }]), false);
  });

  it('ignores later stages and never opens with no Stage 1 steps', () => {
    assert.equal(
      isStageOneComplete([approved, { stageType: 'REGISTRAR', status: 'PENDING' }]),
      true,
    );
    assert.equal(isStageOneComplete([]), false);
  });
});
