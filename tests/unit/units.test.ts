import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  assertCanManageRejectionReason,
  normalizeAliases,
  resolveCreateRejectionReasonScope,
} from '../../src/modules/units/units.policy.js';
import {
  bulkUpsertRoutingRulesSchema,
  createCollegeSchema,
  createDepartmentSchema,
  createRejectionReasonSchema,
  createServiceUnitSchema,
  updateCollegeSchema,
  upsertRoutingRuleSchema,
} from '../../src/modules/units/units.validation.js';

describe('units.policy (T1 Org Structure & Rejection Reasons)', () => {
  it('deduplicates and trims aliases case-insensitively while preserving order', () => {
    const result = normalizeAliases([
      '  Software Eng  ',
      'SE',
      'software eng',
      '',
      '  ',
      'Computer Science',
    ]);
    assert.deepEqual(result, ['Software Eng', 'SE', 'Computer Science']);
  });

  it('allows ADMIN to create global or unit-scoped rejection reasons', () => {
    assert.equal(
      resolveCreateRejectionReasonScope({ role: 'ADMIN', serviceUnitId: null }, undefined),
      null,
    );
    assert.equal(
      resolveCreateRejectionReasonScope({ role: 'ADMIN', serviceUnitId: null }, 'unit-lib'),
      'unit-lib',
    );
  });

  it('restricts SERVICE_OFFICER and DORMITORY_OFFICER to their own unit when creating reasons (BR-10)', () => {
    assert.equal(
      resolveCreateRejectionReasonScope(
        { role: 'SERVICE_OFFICER', serviceUnitId: 'unit-lib' },
        undefined,
      ),
      'unit-lib',
    );

    assert.equal(
      resolveCreateRejectionReasonScope(
        { role: 'DORMITORY_OFFICER', serviceUnitId: 'unit-dorm' },
        'unit-dorm',
      ),
      'unit-dorm',
    );

    assert.throws(
      () =>
        resolveCreateRejectionReasonScope(
          { role: 'SERVICE_OFFICER', serviceUnitId: 'unit-lib' },
          'unit-cafeteria',
        ),
      /own assigned unit/,
    );

    assert.throws(
      () => resolveCreateRejectionReasonScope({ role: 'SERVICE_OFFICER', serviceUnitId: null }),
      /missing its required serviceUnitId/,
    );
  });

  it('prevents officers from modifying global or other-unit rejection reasons', () => {
    assert.doesNotThrow(() =>
      assertCanManageRejectionReason({ role: 'ADMIN', serviceUnitId: null }, null),
    );
    assert.doesNotThrow(() =>
      assertCanManageRejectionReason(
        { role: 'SERVICE_OFFICER', serviceUnitId: 'unit-lib' },
        'unit-lib',
      ),
    );

    assert.throws(
      () =>
        assertCanManageRejectionReason(
          { role: 'SERVICE_OFFICER', serviceUnitId: 'unit-lib' },
          null,
        ),
      /own unit/,
    );
    assert.throws(
      () =>
        assertCanManageRejectionReason(
          { role: 'SERVICE_OFFICER', serviceUnitId: 'unit-lib' },
          'unit-clinic',
        ),
      /own unit/,
    );
  });
});

describe('units.validation schemas', () => {
  it('validates college creation and requires at least one field on update', () => {
    const parsed = createCollegeSchema.parse({
      code: 'CoEEC',
      name: 'College of Electrical Engineering and Computing',
      programDurationYears: 5,
      aliases: ['Electrical & Computing'],
      isDivision: false,
    });
    assert.equal(parsed.programDurationYears, 5);
    assert.equal(parsed.isDivision, false);

    assert.throws(() => updateCollegeSchema.parse({}));
  });

  it('validates department and service unit schemas', () => {
    const dept = createDepartmentSchema.parse({
      collegeId: 'col-1',
      code: 'SE',
      name: 'Software Engineering',
      programDurationYears: null,
    });
    assert.equal(dept.programDurationYears, null);

    const unit = createServiceUnitSchema.parse({
      code: 'LIB',
      name: 'Library',
      isDormitory: false,
      displayOrder: 1,
    });
    assert.equal(unit.displayOrder, 1);
  });

  it('validates routing rules and rejection reason schemas', () => {
    const rule = upsertRoutingRuleSchema.parse({
      studentCategory: 'REGULAR',
      isDormResident: true,
      clearanceType: 'GRADUATION',
      serviceUnitId: 'unit-lib',
      isRequired: true,
    });
    assert.equal(rule.isRequired, true);

    const bulk = bulkUpsertRoutingRulesSchema.parse({ rules: [rule] });
    assert.equal(bulk.rules.length, 1);

    const reason = createRejectionReasonSchema.parse({
      label: 'Other',
      requiresNote: true,
    });
    assert.equal(reason.requiresNote, true);
  });
});
