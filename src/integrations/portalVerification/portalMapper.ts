import type { AcademicStatus } from '@prisma/client';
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
 * Maps raw ASTU portal status strings to internal AcademicStatus enum.
 * Always preserve the raw string alongside this mapped value.
 */
export function mapPortalStatusToAcademicStatus(statusRaw: string): AcademicStatus {
  const normalized = statusRaw.trim().toLowerCase();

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
    return 'CLEARED_GRADUATED';
  }
  if (normalized.includes('withdraw')) {
    return 'WITHDRAWN';
  }
  if (normalized.includes('dismiss')) {
    return 'DISMISSED';
  }
  return 'ACTIVE';
}

export function normalizeDepartmentKey(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export interface DepartmentLookupEntry {
  id: string;
  code: string;
  name: string;
  schoolId: string;
}

const COMMON_DEPT_ALIASES: Record<string, string> = {
  cse: 'CSE',
  'computer science': 'CSE',
  'computer science and engineering': 'CSE',
  se: 'SE',
  'software engineering': 'SE',
  ece: 'ECE',
  'electronics and communication engineering': 'ECE',
  'electrical and computer engineering': 'ECE',
  epce: 'EPCE',
  'electrical power and control engineering': 'EPCE',
  me: 'ME',
  'mechanical engineering': 'ME',
  che: 'CHE',
  'chemical engineering': 'CHE',
  mse: 'MSE',
  'materials science and engineering': 'MSE',
  ce: 'CE',
  'civil engineering': 'CE',
  arch: 'ARCH',
  architecture: 'ARCH',
  ap: 'AP',
  'applied physics': 'AP',
  ac: 'AC',
  'applied chemistry': 'AC',
  am: 'AM',
  'applied mathematics': 'AM',
};

/**
 * Resolves a raw portal department string to an internal Department row if matched.
 * Returns nulls cleanly for unmapped or pre-department students (never drops raw text).
 */
export function matchDepartmentFromPortal(
  departmentRaw: string,
  departments: DepartmentLookupEntry[],
): { deptId: string | null; schoolId: string | null; hasJoinedDepartment: boolean } {
  const key = normalizeDepartmentKey(departmentRaw);
  if (!key || key === 'n a' || key === 'none' || key === 'freshman' || key === 'pre engineering') {
    return { deptId: null, schoolId: null, hasJoinedDepartment: false };
  }

  const byCode = new Map(departments.map((d) => [d.code.trim().toUpperCase(), d]));

  const aliasCode = COMMON_DEPT_ALIASES[key];
  if (aliasCode && byCode.has(aliasCode)) {
    const match = byCode.get(aliasCode)!;
    return { deptId: match.id, schoolId: match.schoolId, hasJoinedDepartment: true };
  }

  for (const dept of departments) {
    if (normalizeDepartmentKey(dept.name) === key || normalizeDepartmentKey(dept.code) === key) {
      return { deptId: dept.id, schoolId: dept.schoolId, hasJoinedDepartment: true };
    }
  }

  return { deptId: null, schoolId: null, hasJoinedDepartment: false };
}

/**
 * Defensively parses a positive year level integer if the portal batch field resembles one.
 * Returns null if the portal sends a calendar cohort year like "2016" or text like "Batch 5".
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
