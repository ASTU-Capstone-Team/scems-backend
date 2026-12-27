import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  canManageInvitationScope,
  validateInvitationTargetPolicy,
} from '../../src/modules/invitations/invitations.policy.js';

describe('invitation authorization policy (FR-AUTH-06 / BR-10)', () => {
  it('allows Admin to invite Registrar without scope IDs and forbids Entity Validators', () => {
    assert.doesNotThrow(() =>
      validateInvitationTargetPolicy(
        { role: 'ADMIN', deptId: null, schoolId: null },
        { role: 'REGISTRAR' },
      ),
    );

    assert.throws(
      () =>
        validateInvitationTargetPolicy(
          { role: 'ADMIN', deptId: null, schoolId: null },
          { role: 'REGISTRAR', deptId: 'dept-1' },
        ),
      /must not include scope IDs/,
    );

    assert.throws(
      () =>
        validateInvitationTargetPolicy(
          { role: 'ADMIN', deptId: null, schoolId: null },
          { role: 'ENTITY_VALIDATOR', entityId: 'ent-1' },
        ),
      /cannot invite role ENTITY_VALIDATOR/,
    );
  });

  it('requires scope IDs for scoped roles', () => {
    assert.throws(
      () =>
        validateInvitationTargetPolicy(
          { role: 'ADMIN', deptId: null, schoolId: null },
          { role: 'DEPT_HEAD' },
        ),
      /requires deptId/,
    );

    assert.throws(
      () =>
        validateInvitationTargetPolicy(
          { role: 'ADMIN', deptId: null, schoolId: null },
          { role: 'SCHOOL_DEAN' },
        ),
      /requires schoolId/,
    );

    assert.throws(
      () =>
        validateInvitationTargetPolicy(
          { role: 'ADMIN', deptId: null, schoolId: null },
          { role: 'SERVICE_OFFICER' },
        ),
      /requires serviceUnitId/,
    );
  });

  it('restricts Dept Heads and School Deans to ENTITY_VALIDATOR invitations in their own scope', () => {
    assert.doesNotThrow(() =>
      validateInvitationTargetPolicy(
        { role: 'DEPT_HEAD', deptId: 'dept-me', schoolId: null },
        { role: 'ENTITY_VALIDATOR', entityId: 'ent-store' },
      ),
    );

    assert.throws(
      () =>
        validateInvitationTargetPolicy(
          { role: 'DEPT_HEAD', deptId: 'dept-me', schoolId: null },
          { role: 'REGISTRAR' },
        ),
      /can only invite ENTITY_VALIDATOR/,
    );

    assert.equal(
      canManageInvitationScope(
        { role: 'DEPT_HEAD', deptId: 'dept-me', schoolId: null },
        {
          role: 'ENTITY_VALIDATOR',
          entity: { ownerType: 'DEPARTMENT', deptId: 'dept-me', schoolId: null },
        },
      ),
      true,
    );

    assert.equal(
      canManageInvitationScope(
        { role: 'DEPT_HEAD', deptId: 'dept-me', schoolId: null },
        {
          role: 'ENTITY_VALIDATOR',
          entity: { ownerType: 'DEPARTMENT', deptId: 'dept-se', schoolId: null },
        },
      ),
      false,
    );

    assert.equal(
      canManageInvitationScope(
        { role: 'SCHOOL_DEAN', deptId: null, schoolId: 'school-1' },
        {
          role: 'ENTITY_VALIDATOR',
          entity: { ownerType: 'SCHOOL', deptId: null, schoolId: 'school-1' },
        },
      ),
      true,
    );

    assert.equal(
      canManageInvitationScope(
        { role: 'SCHOOL_DEAN', deptId: null, schoolId: 'school-1' },
        {
          role: 'ENTITY_VALIDATOR',
          entity: { ownerType: 'DEPARTMENT', deptId: 'dept-se', schoolId: null },
        },
      ),
      false,
    );
  });

  it('blocks students and officers from sending invitations', () => {
    assert.throws(
      () =>
        validateInvitationTargetPolicy(
          { role: 'STUDENT', deptId: null, schoolId: null },
          { role: 'ENTITY_VALIDATOR', entityId: 'ent-1' },
        ),
      /do not have permission/,
    );
  });
});
