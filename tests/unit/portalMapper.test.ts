import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildOfficialFullName,
  computeYearLevel,
  detectPortalChallenge,
  extractStudentIdFromOption,
  filterExactNameMatches,
  inferEnrollmentFromStudentId,
  mapPortalStatusToAcademicStatus,
  matchAcademicUnitFromPortal,
  matchSelect2Option,
  normalizeFullName,
  normalizeStudentId,
  parseAdmissionYearStart,
  parsePortalRegistrationStatus,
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
        batch: '2023/2024',
        status: 'On Campus',
        photoUrl: null,
      },
      {
        firstName: 'Abebe',
        fatherName: 'Kebede',
        grandfatherName: 'Tola',
        fullName: 'Abebe Kebede Tola',
        department: 'Civil Engineering',
        batch: '2023/2024',
        status: 'On Campus',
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

  it('parses registration status and maps portal status strings to AcademicStatus cleanly', () => {
    assert.equal(parsePortalRegistrationStatus('On-Campus'), 'ON_CAMPUS');
    assert.equal(parsePortalRegistrationStatus('In Campus'), 'ON_CAMPUS');
    assert.equal(parsePortalRegistrationStatus('Off Campus'), 'OFF_CAMPUS');
    assert.equal(parsePortalRegistrationStatus('Graduate / Alumnus'), 'GRADUATED');
    assert.equal(parsePortalRegistrationStatus('Graduating Candidate'), 'GRADUATING');
    assert.equal(parsePortalRegistrationStatus('Withdrawn'), 'WITHDRAWN');
    assert.equal(parsePortalRegistrationStatus('Dismissed'), 'DISMISSED');
    assert.equal(parsePortalRegistrationStatus('Something Unknown'), 'UNKNOWN');

    assert.equal(mapPortalStatusToAcademicStatus('On-Campus'), 'ACTIVE');
    assert.equal(mapPortalStatusToAcademicStatus('Off Campus'), 'ACTIVE');
    assert.equal(mapPortalStatusToAcademicStatus('Graduating Candidate'), 'GRADUATING');
    assert.equal(mapPortalStatusToAcademicStatus('Graduate / Alumnus'), 'CLEARED_GRADUATED');
    assert.equal(mapPortalStatusToAcademicStatus('Withdrawn'), 'WITHDRAWN');
    assert.equal(mapPortalStatusToAcademicStatus('Dismissed'), 'DISMISSED');
  });

  it('derives enrollment category and dorm residency from Student ID prefix', () => {
    assert.deepEqual(inferEnrollmentFromStudentId(' ugr/10001/14 '), {
      category: 'REGULAR',
      isDormResident: true,
      source: 'ID_PREFIX_UGR',
    });
    assert.deepEqual(inferEnrollmentFromStudentId('PGR/30001/16'), {
      category: 'POSTGRADUATE',
      isDormResident: true,
      source: 'ID_PREFIX_PGR',
    });
    assert.deepEqual(inferEnrollmentFromStudentId('EXT/20001/15'), {
      category: null,
      isDormResident: false,
      source: 'ID_PREFIX_OTHER',
    });
  });

  it('resolves DB-backed departments (auto-college), college-only divisions, and aliases', () => {
    const colleges = [
      {
        id: 'c-coans',
        code: 'CoANS',
        name: 'College of Applied Natural Sciences',
        aliases: ['Applied Natural Sciences'],
        programDurationYears: 4,
        isDivision: false,
      },
      {
        id: 'c-coeec',
        code: 'CoEEC',
        name: 'College of Electrical Engineering and Computing',
        aliases: [],
        programDurationYears: 5,
        isDivision: false,
      },
      {
        id: 'c-fpd',
        code: 'FPD',
        name: 'Freshman Programs Division',
        aliases: ['Freshman', 'Pre-Engineering'],
        programDurationYears: 1,
        isDivision: true,
      },
    ];
    const departments = [
      {
        id: 'd-se',
        code: 'SE',
        name: 'Software Engineering',
        aliases: ['Software Eng'],
        collegeId: 'c-coeec',
        programDurationYears: null,
      },
      {
        id: 'd-pharm',
        code: 'PHARM',
        name: 'Pharmacy',
        aliases: ['BPharm'],
        collegeId: 'c-coans',
        programDurationYears: 5,
      },
      {
        id: 'd-chm',
        code: 'CHM',
        name: 'Applied Chemistry',
        aliases: ['Industrial Chemistry'],
        collegeId: 'c-coans',
        programDurationYears: null,
      },
    ];

    assert.deepEqual(
      matchAcademicUnitFromPortal('Department of Software Engineering', colleges, departments),
      {
        deptId: 'd-se',
        collegeId: 'c-coeec',
        hasJoinedDepartment: true,
        matchedBy: 'DEPARTMENT',
        programDurationYears: 5,
      },
    );
    assert.deepEqual(
      matchAcademicUnitFromPortal(
        'BSc Degree in Software Engineering (Undergraduate Regular)',
        colleges,
        departments,
      ),
      {
        deptId: 'd-se',
        collegeId: 'c-coeec',
        hasJoinedDepartment: true,
        matchedBy: 'DEPARTMENT',
        programDurationYears: 5,
      },
    );
    assert.deepEqual(matchAcademicUnitFromPortal('Pharmacy', colleges, departments), {
      deptId: 'd-pharm',
      collegeId: 'c-coans',
      hasJoinedDepartment: true,
      matchedBy: 'DEPARTMENT',
      programDurationYears: 5,
    });
    assert.deepEqual(matchAcademicUnitFromPortal('Industrial Chemistry', colleges, departments), {
      deptId: 'd-chm',
      collegeId: 'c-coans',
      hasJoinedDepartment: true,
      matchedBy: 'DEPARTMENT',
      programDurationYears: 4,
    });
    assert.deepEqual(matchAcademicUnitFromPortal('Freshman', colleges, departments), {
      deptId: null,
      collegeId: 'c-fpd',
      hasJoinedDepartment: false,
      matchedBy: 'COLLEGE',
      programDurationYears: 1,
    });
    assert.deepEqual(matchAcademicUnitFromPortal('Unknown New Dept', colleges, departments), {
      deptId: null,
      collegeId: null,
      hasJoinedDepartment: false,
      matchedBy: 'NONE',
      programDurationYears: null,
    });
  });

  it('parses admission years and computes year level after Meskerem respecting status', () => {
    assert.equal(parseAdmissionYearStart('2023/2024'), 2023);
    assert.equal(parseAdmissionYearStart('2023/24'), 2023);
    assert.equal(parseAdmissionYearStart('2016'), 2023); // EC -> Gregorian
    assert.equal(parseAdmissionYearStart('2024'), 2024);
    assert.equal(parseAdmissionYearStart('Unknown'), null);

    // December 2026 (after Meskerem 2026): 2023/2024 cohort is in Year 4
    const dec2026 = new Date('2026-12-30T00:00:00Z');
    assert.deepEqual(
      computeYearLevel({
        admissionYearStart: 2023,
        programDurationYears: 5,
        registrationStatus: 'ON_CAMPUS',
        now: dec2026,
      }),
      { yearLevel: 4, isEstimated: false, needsConfirmation: false, isGraduated: false },
    );

    // August 2026 (before Meskerem 2026): still in 2025/2026 academic year -> Year 3
    const aug2026 = new Date('2026-08-20T00:00:00Z');
    assert.deepEqual(
      computeYearLevel({
        admissionYearStart: 2023,
        programDurationYears: 5,
        registrationStatus: 'ON_CAMPUS',
        now: aug2026,
      }),
      { yearLevel: 3, isEstimated: false, needsConfirmation: false, isGraduated: false },
    );

    // Capped at program duration (4 yrs for Applied Sciences)
    assert.deepEqual(
      computeYearLevel({
        admissionYearStart: 2020,
        programDurationYears: 4,
        registrationStatus: 'ON_CAMPUS',
        now: dec2026,
      }),
      { yearLevel: 4, isEstimated: false, needsConfirmation: false, isGraduated: false },
    );

    // OFF_CAMPUS flags as estimated / needsConfirmation
    assert.deepEqual(
      computeYearLevel({
        admissionYearStart: 2023,
        programDurationYears: 5,
        registrationStatus: 'OFF_CAMPUS',
        now: dec2026,
      }),
      { yearLevel: 4, isEstimated: true, needsConfirmation: true, isGraduated: false },
    );

    // GRADUATED stops incrementing at program duration
    assert.deepEqual(
      computeYearLevel({
        admissionYearStart: 2019,
        programDurationYears: 5,
        registrationStatus: 'GRADUATED',
        now: dec2026,
      }),
      { yearLevel: 5, isEstimated: false, needsConfirmation: false, isGraduated: true },
    );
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
        batchRaw: '2023/2024',
        statusRaw: 'On Campus',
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
