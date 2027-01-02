import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  assertCanChangeUserStatus,
  normalizeAndValidateUserScope,
} from '../../src/modules/users/users.policy.js';

describe('admin users policy (FR-ADM-03 / BR-10 / BR-12)', () => {
  it('blocks Admin self-deactivation while permitting other status updates', () => {
    assert.throws(
      () => assertCanChangeUserStatus('admin-1', 'admin-1', false),
      /cannot deactivate their own account/,
    );

    assert.doesNotThrow(() => assertCanChangeUserStatus('admin-1', 'admin-1', true));
    assert.doesNotThrow(() => assertCanChangeUserStatus('admin-1', 'staff-2', false));
  });

  it('rejects scope fields on university-wide or student roles', () => {
    for (const role of ['STUDENT', 'ADMIN', 'REGISTRAR'] as const) {
      assert.deepEqual(normalizeAndValidateUserScope(role, {}), {
        serviceUnitId: null,
        deptId: null,
        collegeId: null,
        entityId: null,
      });

      assert.throws(
        () => normalizeAndValidateUserScope(role, { deptId: 'dept-1' }),
        /do not take unit, department, college, or entity scope assignments/,
      );
    }
  });

  it('enforces single-target scope matching for each staff role', () => {
    assert.deepEqual(
      normalizeAndValidateUserScope('SERVICE_OFFICER', { serviceUnitId: 'unit-lib' }),
      {
        serviceUnitId: 'unit-lib',
        deptId: null,
        collegeId: null,
        entityId: null,
      },
    );

    assert.deepEqual(
      normalizeAndValidateUserScope('DORMITORY_OFFICER', { serviceUnitId: 'unit-dorm' }),
      {
        serviceUnitId: 'unit-dorm',
        deptId: null,
        collegeId: null,
        entityId: null,
      },
    );

    assert.deepEqual(normalizeAndValidateUserScope('DEPT_HEAD', { deptId: 'dept-se' }), {
      serviceUnitId: null,
      deptId: 'dept-se',
      collegeId: null,
      entityId: null,
    });

    assert.deepEqual(normalizeAndValidateUserScope('COLLEGE_DEAN', { collegeId: 'col-coeec' }), {
      serviceUnitId: null,
      deptId: null,
      collegeId: 'col-coeec',
      entityId: null,
    });

    assert.deepEqual(normalizeAndValidateUserScope('ENTITY_VALIDATOR', { entityId: 'ent-1' }), {
      serviceUnitId: null,
      deptId: null,
      collegeId: null,
      entityId: 'ent-1',
    });

    assert.throws(
      () => normalizeAndValidateUserScope('ENTITY_VALIDATOR', {}),
      /requires an entityId/,
    );
    assert.throws(
      () => normalizeAndValidateUserScope('DEPT_HEAD', { deptId: 'd-1', collegeId: 'c-1' }),
      /only be assigned to a deptId/,
    );
    assert.throws(
      () => normalizeAndValidateUserScope('SERVICE_OFFICER', { entityId: 'ent-1' }),
      /requires a serviceUnitId/,
    );
  });
});
