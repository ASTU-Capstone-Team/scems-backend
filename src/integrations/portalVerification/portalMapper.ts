import type { AcademicStatus, RegistrationStatus, StudentCategory } from '@prisma/client';
import type { PortalStudentRow } from './portalVerification.interface.js';

/**
 * Normalizes a student full name for case-insensitive, whitespace-tolerant comparison.
 */
export function normalizeFullName(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Normalizes a university Student ID (e.g., " ugr / 10001 / 14 " -> "UGR/10001/14").
 */
export function normalizeStudentId(value: string): string {
  return value.trim().replace(/\s+/g, '').toUpperCase();
}

/**
 * Joins ASTU's 3-part name columns cleanly.
 */
export function buildOfficialFullName(
  firstName: string,
  fatherName: string,
  grandfatherName: string,
): string {
  return [firstName, fatherName, grandfatherName]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(' ');
}

/**
 * Extracts student ID enclosed in parentheses from a Select2 option label,
 * e.g., "Abebe Kebede Lemma (UGR/10001/14)" -> "UGR/10001/14".
 */
export function extractStudentIdFromOption(optionText: string): string | null {
  const match = optionText.match(/\(([A-Za-z0-9/_-]+)\)/);
  return match?.[1] ? match[1].trim() : null;
}

/**
 * Filters Page 1 table rows to exact normalized full-name matches.
 */
export function filterExactNameMatches(
  rows: PortalStudentRow[],
  submittedFullName: string,
): PortalStudentRow[] {
  const target = normalizeFullName(submittedFullName);
  return rows.filter((row) => normalizeFullName(row.fullName) === target);
}

export interface Select2OptionMatchResult {
  matchedOptionText: string | null;
  matchedStudentId: string | null;
  nameMatchedOptionsCount: number;
  extractedIds: string[];
  ambiguous: boolean;
}

/**
 * Inspects ALL Select2 options returned on Page 2 to avoid the duplicate-name
 * first-match bug from the legacy script.
 */
export function matchSelect2Option(
  optionTexts: string[],
  officialFullName: string,
  submittedStudentId: string,
): Select2OptionMatchResult {
  const targetName = normalizeFullName(officialFullName);
  const targetId = normalizeStudentId(submittedStudentId);

  const nameMatchedOptions = optionTexts.filter((text) =>
    normalizeFullName(text).includes(targetName),
  );

  const extractedIds: string[] = [];
  const exactIdMatches: Array<{ text: string; studentId: string }> = [];

  for (const text of nameMatchedOptions) {
    const id = extractStudentIdFromOption(text);
    if (!id) continue;
    extractedIds.push(id);
    if (normalizeStudentId(id) === targetId) {
      exactIdMatches.push({ text, studentId: id });
    }
  }

  if (exactIdMatches.length === 1) {
    return {
      matchedOptionText: exactIdMatches[0]!.text,
      matchedStudentId: exactIdMatches[0]!.studentId,
      nameMatchedOptionsCount: nameMatchedOptions.length,
      extractedIds,
      ambiguous: false,
    };
  }

  if (exactIdMatches.length > 1) {
    return {
      matchedOptionText: null,
      matchedStudentId: null,
      nameMatchedOptionsCount: nameMatchedOptions.length,
      extractedIds,
      ambiguous: true,
    };
  }

  return {
    matchedOptionText: null,
    matchedStudentId: null,
    nameMatchedOptionsCount: nameMatchedOptions.length,
    extractedIds,
    ambiguous: false,
  };
}

/**
 * Parses the ASTU portal status column (next to admission year) into a structured
 * RegistrationStatus enum while callers still preserve the raw portal string verbatim.
 */
export function parsePortalRegistrationStatus(statusRaw: string): RegistrationStatus {
  const normalized = statusRaw.trim().toLowerCase().replace(/[-_]+/g, ' ').replace(/\s+/g, ' ');

  if (!normalized) return 'UNKNOWN';

  if (
    normalized.includes('graduating') ||
    normalized.includes('candidate') ||
    normalized.includes('final year')
  ) {
    return 'GRADUATING';
  }
  if (
    normalized.includes('graduate') ||
    normalized.includes('graduated') ||
    normalized.includes('alumnus') ||
    normalized.includes('alumni')
  ) {
    return 'GRADUATED';
  }
  if (normalized.includes('withdraw')) {
    return 'WITHDRAWN';
  }
  if (normalized.includes('dismiss')) {
    return 'DISMISSED';
  }
  if (normalized.includes('off campus') || normalized.includes('offcampus')) {
    return 'OFF_CAMPUS';
  }
  if (
    normalized.includes('on campus') ||
    normalized.includes('oncampus') ||
    normalized.includes('in campus') ||
    normalized.includes('incampus') ||
    normalized.includes('active') ||
    normalized.includes('enrolled')
  ) {
    return 'ON_CAMPUS';
  }
  return 'UNKNOWN';
}

/**
 * Maps raw ASTU portal status strings to internal AcademicStatus enum.
 * Always preserve the raw string alongside this mapped value.
 */
export function mapPortalStatusToAcademicStatus(statusRaw: string): AcademicStatus {
  const regStatus = parsePortalRegistrationStatus(statusRaw);
  switch (regStatus) {
    case 'GRADUATING':
      return 'GRADUATING';
    case 'GRADUATED':
      return 'CLEARED_GRADUATED';
    case 'WITHDRAWN':
      return 'WITHDRAWN';
    case 'DISMISSED':
      return 'DISMISSED';
    default:
      return 'ACTIVE';
  }
}

export interface EnrollmentFromIdResult {
  category: StudentCategory | null;
  isDormResident: boolean;
  source: 'ID_PREFIX_UGR' | 'ID_PREFIX_PGR' | 'ID_PREFIX_OTHER';
}

/**
 * Derives enrollment category and dormitory residency from ASTU Student ID prefix:
 * - UGR* -> Regular Undergraduate (isDormResident = true)
 * - PGR* -> Regular Postgraduate (isDormResident = true)
 * - Any other prefix -> isDormResident = false (category confirmed if unrecognized)
 */
export function inferEnrollmentFromStudentId(studentId: string): EnrollmentFromIdResult {
  const normalized = normalizeStudentId(studentId);
  if (normalized.startsWith('UGR')) {
    return { category: 'REGULAR', isDormResident: true, source: 'ID_PREFIX_UGR' };
  }
  if (normalized.startsWith('PGR')) {
    return { category: 'POSTGRADUATE', isDormResident: true, source: 'ID_PREFIX_PGR' };
  }
  return { category: null, isDormResident: false, source: 'ID_PREFIX_OTHER' };
}

export function normalizeAcademicKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ') // strip trailing program tags like "(Undergraduate Regular)"
    .replace(/&/g, ' and ')
    .replace(
      /^(?:(?:b\.?\s*sc\.?|m\.?\s*sc\.?|b\.?\s*a\.?|m\.?\s*a\.?|b\.?\s*pharm\.?|ph\.?\s*d\.?|bachelor(?:'s)?|master(?:'s)?|doctorate)\s+)?(?:degree\s+)?(?:in|of)\s+/i,
      '',
    )
    .replace(/^(?:department|college|school)\s+of\s+/i, '')
    .replace(/\bprogram\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export interface CollegeLookupEntry {
  id: string;
  code: string;
  name: string;
  aliases: string[];
  programDurationYears: number;
  isDivision: boolean;
}

export interface DepartmentLookupEntry {
  id: string;
  code: string;
  name: string;
  aliases: string[];
  collegeId: string;
  programDurationYears: number | null;
}

export interface AcademicMatchResult {
  deptId: string | null;
  collegeId: string | null;
  hasJoinedDepartment: boolean;
  matchedBy: 'DEPARTMENT' | 'COLLEGE' | 'NONE';
  programDurationYears: number | null;
}

/**
 * Resolves a raw portal department/college string using DB-backed Colleges and Departments
 * (including Admin-editable aliases).
 * - Department match automatically fills its parent College and sets hasJoinedDepartment = true.
 * - College/Division-only match sets collegeId with deptId = null (hasJoinedDepartment = false).
 */
export function matchAcademicUnitFromPortal(
  rawValue: string,
  colleges: CollegeLookupEntry[],
  departments: DepartmentLookupEntry[],
): AcademicMatchResult {
  const key = normalizeAcademicKey(rawValue);
  if (!key || key === 'n a' || key === 'none') {
    return {
      deptId: null,
      collegeId: null,
      hasJoinedDepartment: false,
      matchedBy: 'NONE',
      programDurationYears: null,
    };
  }

  const collegeById = new Map(colleges.map((c) => [c.id, c]));

  for (const dept of departments) {
    const candidates = [dept.code, dept.name, ...dept.aliases];
    if (candidates.some((c) => normalizeAcademicKey(c) === key)) {
      const parentCollege = collegeById.get(dept.collegeId);
      return {
        deptId: dept.id,
        collegeId: dept.collegeId,
        hasJoinedDepartment: true,
        matchedBy: 'DEPARTMENT',
        programDurationYears: dept.programDurationYears ?? parentCollege?.programDurationYears ?? 4,
      };
    }
  }

  for (const college of colleges) {
    const candidates = [college.code, college.name, ...college.aliases];
    if (candidates.some((c) => normalizeAcademicKey(c) === key)) {
      return {
        deptId: null,
        collegeId: college.id,
        hasJoinedDepartment: false,
        matchedBy: 'COLLEGE',
        programDurationYears: college.programDurationYears,
      };
    }
  }

  return {
    deptId: null,
    collegeId: null,
    hasJoinedDepartment: false,
    matchedBy: 'NONE',
    programDurationYears: null,
  };
}

/**
 * Parses a Gregorian admission start year from ASTU portal batch values:
 * - "2023/2024" or "2023/24" -> 2023
 * - "2023" (Gregorian >= 2020) -> 2023
 * - "2016" (Ethiopian Calendar cohort year 1995..2019) -> 2016 + 7 = 2023
 * Returns null if the batch string cannot be parsed as an admission year.
 */
export function parseAdmissionYearStart(batchRaw: string): number | null {
  const trimmed = batchRaw.trim();
  if (!trimmed) return null;

  const slashMatch = trimmed.match(/\b(20\d{2})\s*[/–-]\s*(\d{2,4})\b/);
  if (slashMatch?.[1]) {
    const firstYear = Number(slashMatch[1]);
    // Academic year in Ethiopian Calendar formatted like "2016/2017" -> convert to Gregorian (+7)
    if (firstYear >= 1995 && firstYear <= 2019) {
      return firstYear + 7;
    }
    return firstYear;
  }

  const singleYearMatch = trimmed.match(/^(?:batch\s*)?(20\d{2})(?:\s*(?:e\.?c\.?|ec))?$/i);
  if (singleYearMatch?.[1]) {
    const year = Number(singleYearMatch[1]);
    const isExplicitEc = /e\.?c\.?$/i.test(trimmed);
    if (isExplicitEc || (year >= 1995 && year <= 2019)) {
      return year + 7;
    }
    return year;
  }

  return null;
}

/**
 * Returns the Gregorian starting year of the current Ethiopian academic year.
 * Advances in `advanceMonth` (default 9 = Meskerem / September).
 */
export function computeAcademicYearStart(now: Date = new Date(), advanceMonth = 9): number {
  const month = now.getUTCMonth() + 1; // 1..12
  const year = now.getUTCFullYear();
  return month >= advanceMonth ? year : year - 1;
}

export interface ComputedYearLevelResult {
  yearLevel: number | null;
  isEstimated: boolean;
  needsConfirmation: boolean;
  isGraduated: boolean;
}

/**
 * Computes a student's current year level using admission year, Meskerem (September) rollover,
 * program duration (4 yrs Applied Science, 5 yrs Engineering & Pharmacy, 1 yr Freshman),
 * and portal registration status.
 */
export function computeYearLevel(input: {
  admissionYearStart: number | null;
  programDurationYears?: number | null;
  registrationStatus?: RegistrationStatus | null;
  now?: Date;
  advanceMonth?: number;
}): ComputedYearLevelResult {
  const duration =
    input.programDurationYears && input.programDurationYears > 0 ? input.programDurationYears : 5;
  const regStatus = input.registrationStatus ?? 'UNKNOWN';

  if (regStatus === 'GRADUATED') {
    return {
      yearLevel: input.programDurationYears ?? null,
      isEstimated: false,
      needsConfirmation: false,
      isGraduated: true,
    };
  }

  if (!input.admissionYearStart) {
    return {
      yearLevel: null,
      isEstimated: false,
      needsConfirmation: true,
      isGraduated: false,
    };
  }

  const academicYearStart = computeAcademicYearStart(input.now, input.advanceMonth ?? 9);
  const rawYear = Math.max(1, academicYearStart - input.admissionYearStart + 1);
  const cappedYear = Math.min(rawYear, duration);

  const needsConfirmation =
    regStatus === 'OFF_CAMPUS' ||
    regStatus === 'WITHDRAWN' ||
    regStatus === 'DISMISSED' ||
    regStatus === 'UNKNOWN';

  return {
    yearLevel: cappedYear,
    isEstimated: needsConfirmation,
    needsConfirmation,
    isGraduated: false,
  };
}

/**
 * Defensively parses an explicit positive year level integer if a source provides one directly
 * (e.g., "4" or "Year 5"). Returns null for cohort years like "2016" or "2023/2024".
 */
export function parseYearLevelFromBatch(batchRaw: string): number | null {
  const trimmed = batchRaw.trim();
  const simpleMatch = trimmed.match(/^(?:year\s*)?([1-9]|10)(?:st|nd|rd|th)?$/i);
  if (simpleMatch?.[1]) {
    return Number(simpleMatch[1]);
  }
  return null;
}

/**
 * Detects whether a portal URL or HTML snippet indicates a login redirect or anti-bot challenge.
 */
export function detectPortalChallenge(
  url: string,
  bodySnippet: string,
  statusCode: number,
): boolean {
  if (statusCode === 403 || statusCode === 429) {
    return true;
  }

  const lowerUrl = url.toLowerCase();
  if (lowerUrl.includes('/login') || lowerUrl.includes('/signin') || lowerUrl.includes('/auth')) {
    return true;
  }

  const lowerBody = bodySnippet.toLowerCase();
  const challengeMarkers = [
    'cf-turnstile',
    'g-recaptcha',
    'hcaptcha',
    'verify you are human',
    'checking your browser',
    'access denied',
  ];
  return challengeMarkers.some((marker) => lowerBody.includes(marker));
}
