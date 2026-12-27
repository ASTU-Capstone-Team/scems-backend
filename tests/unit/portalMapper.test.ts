import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildOfficialFullName,
  detectPortalChallenge,
  extractStudentIdFromOption,
  filterExactNameMatches,
  mapPortalStatusToAcademicStatus,
  matchDepartmentFromPortal,
  matchSelect2Option,
  normalizeFullName,
  normalizeStudentId,
  parseYearLevelFromBatch,
} from '../../src/integrations/portalVerification/portalMapper.js';
import { MockPortalVerificationService } from '../../src/integrations/portalVerification/mockPortalVerification.service.js';
import { PortalCircuitBreaker } from '../../src/integrations/portalVerification/verificationQueue.service.js';

describe('portalMapper', () => {
  it('normalizes 3-part names and student IDs safely', () => {
    assert.equal(normalizeFullName('  Abebe   Kebede\tLemma  '), 'abebe kebede lemma');
    assert.equal(normalizeStudentId(' ugr / 10001 / 14 '), 'UGR/10001/14');
    assert.equal(buildOfficialFullName('Abebe', ' Kebede ', 'Lemma'), 'Abebe Kebede Lemma');
  });

  it('extracts student IDs including slashes, hyphens, and underscores', () => {
    assert.equal(extractStudentIdFromOption('Abebe Kebede Lemma (UGR/10001/14)'), 'UGR/10001/14');
    assert.equal(extractStudentIdFromOption('Sara Test (EXT-2025_01)'), 'EXT-2025_01');
    assert.equal(extractStudentIdFromOption('No ID here'), null);
  });

  it('filters Page 1 rows to exact normalized full name matches only', () => {
    const rows = [
      {
        firstName: 'Abebe',
        fatherName: 'Kebede',
        grandfatherName: 'Lemma',
        fullName: 'Abebe Kebede Lemma',
        department: 'Software Engineering',
        batch: '2014',
        status: 'Active',
        photoUrl: null,
      },
      {
        firstName: 'Abebe',
        fatherName: 'Kebede',
        grandfatherName: 'Tola',
        fullName: 'Abebe Kebede Tola',
        department: 'Civil Engineering',
        batch: '2014',
        status: 'Active',
        photoUrl: null,
      },
    ];
    const matches = filterExactNameMatches(rows, '  abebe kebede   lemma ');
    assert.equal(matches.length, 1);
    assert.equal(matches[0]?.department, 'Software Engineering');
  });

  it('disambiguates duplicate full names on Page 2 by inspecting all Select2 options', () => {
    const options = [
      'Abebe Kebede Lemma (UGR/10001/14)',
      'Abebe Kebede Lemma (UGR/99999/15)',
      'Abebe Kebede Tola (UGR/22222/14)',
    ];

    const secondStudent = matchSelect2Option(options, 'Abebe Kebede Lemma', 'ugr/99999/15');
    assert.equal(secondStudent.matchedStudentId, 'UGR/99999/15');
    assert.equal(secondStudent.nameMatchedOptionsCount, 2);
    assert.equal(secondStudent.ambiguous, false);

    const mismatch = matchSelect2Option(options, 'Abebe Kebede Lemma', 'UGR/55555/14');
    assert.equal(mismatch.matchedStudentId, null);
    assert.equal(mismatch.nameMatchedOptionsCount, 2);
    assert.equal(mismatch.ambiguous, false);
  });

  it('maps portal status strings to AcademicStatus cleanly', () => {
    assert.equal(mapPortalStatusToAcademicStatus('Active Student'), 'ACTIVE');
    assert.equal(mapPortalStatusToAcademicStatus('Graduating Candidate'), 'GRADUATING');
    assert.equal(mapPortalStatusToAcademicStatus('Graduate / Alumnus'), 'CLEARED_GRADUATED');
    assert.equal(mapPortalStatusToAcademicStatus('Withdrawn'), 'WITHDRAWN');
    assert.equal(mapPortalStatusToAcademicStatus('Dismissed'), 'DISMISSED');
  });

  it('matches department aliases and keeps pre-dept/unknown strings unmapped', () => {
    const departments = [
      { id: 'd-cse', code: 'CSE', name: 'Computer Science and Engineering', schoolId: 's-soeec' },
      { id: 'd-me', code: 'ME', name: 'Mechanical Engineering', schoolId: 's-somcme' },
    ];

    assert.deepEqual(matchDepartmentFromPortal('Computer Science & Engineering', departments), {
      deptId: 'd-cse',
      schoolId: 's-soeec',
      hasJoinedDepartment: true,
    });
    assert.deepEqual(matchDepartmentFromPortal('Freshman', departments), {
      deptId: null,
      schoolId: null,
      hasJoinedDepartment: false,
    });
    assert.deepEqual(matchDepartmentFromPortal('Unknown New Department', departments), {
      deptId: null,
      schoolId: null,
      hasJoinedDepartment: false,
    });
  });

  it('parses year level defensively and detects portal challenges', () => {
    assert.equal(parseYearLevelFromBatch('4'), 4);
    assert.equal(parseYearLevelFromBatch('Year 5'), 5);
    assert.equal(parseYearLevelFromBatch('2015'), null);

    assert.equal(detectPortalChallenge('https://portal.astu.edu.et/login', '', 200), true);
    assert.equal(detectPortalChallenge('https://portal.astu.edu.et/pages', '', 429), true);
    assert.equal(
      detectPortalChallenge('https://portal.astu.edu.et/pages', 'g-recaptcha widget', 200),
      true,
    );
    assert.equal(
      detectPortalChallenge(
        'https://portal.astu.edu.et/pages/student_verification',
        'Student verification table',
        200,
      ),
      false,
    );
  });
});

describe('MockPortalVerificationService', () => {
  it('verifies matching record and reports name/ID mismatches accurately', async () => {
    const service = new MockPortalVerificationService([
      {
        officialFullName: 'Abebe Kebede Lemma',
        firstName: 'Abebe',
        fatherName: 'Kebede',
        grandfatherName: 'Lemma',
        officialStudentId: 'UGR/10001/14',
        departmentRaw: 'Software Engineering',
        batchRaw: '2014',
        statusRaw: 'Active',
        photoUrl: null,
      },
    ]);

    const ok = await service.verifyStudent({
      submittedFullName: 'abebe kebede lemma',
      submittedStudentId: 'ugr/10001/14',
    });
    assert.equal(ok.ok, true);

    const wrongId = await service.verifyStudent({
      submittedFullName: 'Abebe Kebede Lemma',
      submittedStudentId: 'UGR/99999/14',
    });
    assert.equal(wrongId.ok, false);
    if (!wrongId.ok) {
      assert.equal(wrongId.step1Matched, true);
      assert.equal(wrongId.errorCode, 'STUDENT_ID_MISMATCH');
    }

    const wrongName = await service.verifyStudent({
      submittedFullName: 'Unknown Student Name',
      submittedStudentId: 'UGR/10001/14',
    });
    assert.equal(wrongName.ok, false);
    if (!wrongName.ok) {
      assert.equal(wrongName.errorCode, 'STUDENT_NAME_NOT_FOUND');
    }
  });
});

describe('PortalCircuitBreaker', () => {
  it('opens after 5 consecutive tripping failures and resets after cooldown', () => {
    const breaker = new PortalCircuitBreaker();
    const start = 1_000_000;

    for (let i = 0; i < 4; i += 1) {
      breaker.recordFailure(true, start);
      assert.equal(breaker.isOpen(start), false);
    }

    breaker.recordFailure(true, start);
    assert.equal(breaker.isOpen(start + 1000), true);
    assert.equal(breaker.isOpen(start + 5 * 60 * 1000 + 1), false);
  });
});
