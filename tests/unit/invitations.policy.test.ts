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
        { role: 'ADMIN', deptId: null, collegeId: null },
        { role: 'REGISTRAR' },
      ),
    );

    assert.throws(
      () =>
        validateInvitationTargetPolicy(
          { role: 'ADMIN', deptId: null, collegeId: null },
          { role: 'REGISTRAR', deptId: 'dept-1' },
        ),
      /must not include scope IDs/,
    );

    assert.throws(
      () =>
        validateInvitationTargetPolicy(
          { role: 'ADMIN', deptId: null, collegeId: null },
          { role: 'ENTITY_VALIDATOR', entityId: 'ent-1' },
        ),
      /cannot invite role ENTITY_VALIDATOR/,
    );
  });

  it('requires scope IDs for scoped roles', () => {
    assert.throws(
      () =>
        validateInvitationTargetPolicy(
          { role: 'ADMIN', deptId: null, collegeId: null },
          { role: 'DEPT_HEAD' },
        ),
      /requires deptId/,
    );

    assert.throws(
      () =>
        validateInvitationTargetPolicy(
          { role: 'ADMIN', deptId: null, collegeId: null },
          { role: 'COLLEGE_DEAN' },
        ),
      /requires collegeId/,
    );

    assert.throws(
      () =>
        validateInvitationTargetPolicy(
          { role: 'ADMIN', deptId: null, collegeId: null },
          { role: 'SERVICE_OFFICER' },
        ),
      /requires serviceUnitId/,
    );
  });

  it('restricts Dept Heads and College Deans to ENTITY_VALIDATOR invitations in their own scope', () => {
    assert.doesNotThrow(() =>
      validateInvitationTargetPolicy(
        { role: 'DEPT_HEAD', deptId: 'dept-me', collegeId: null },
        { role: 'ENTITY_VALIDATOR', entityId: 'ent-store' },
      ),
    );

    assert.throws(
      () =>
        validateInvitationTargetPolicy(
          { role: 'DEPT_HEAD', deptId: 'dept-me', collegeId: null },
          { role: 'REGISTRAR' },
        ),
      /can only invite ENTITY_VALIDATOR/,
    );

    assert.equal(
      canManageInvitationScope(
        { role: 'DEPT_HEAD', deptId: 'dept-me', collegeId: null },
        {
          role: 'ENTITY_VALIDATOR',
          entity: { ownerType: 'DEPARTMENT', deptId: 'dept-me', collegeId: null },
        },
      ),
      true,
    );

    assert.equal(
      canManageInvitationScope(
        { role: 'DEPT_HEAD', deptId: 'dept-me', collegeId: null },
        {
          role: 'ENTITY_VALIDATOR',
          entity: { ownerType: 'DEPARTMENT', deptId: 'dept-se', collegeId: null },
        },
      ),
      false,
    );

    assert.equal(
      canManageInvitationScope(
        { role: 'COLLEGE_DEAN', deptId: null, collegeId: 'college-1' },
        {
          role: 'ENTITY_VALIDATOR',
          entity: { ownerType: 'COLLEGE', deptId: null, collegeId: 'college-1' },
        },
      ),
      true,
    );

    assert.equal(
      canManageInvitationScope(
        { role: 'COLLEGE_DEAN', deptId: null, collegeId: 'college-1' },
        {
          role: 'ENTITY_VALIDATOR',
          entity: { ownerType: 'DEPARTMENT', deptId: 'dept-se', collegeId: null },
        },
      ),
      false,
    );
  });

  it('blocks students and officers from sending invitations', () => {
    assert.throws(
      () =>
        validateInvitationTargetPolicy(
          { role: 'STUDENT', deptId: null, collegeId: null },
          { role: 'ENTITY_VALIDATOR', entityId: 'ent-1' },
        ),
      /do not have permission/,
    );
  });
});
