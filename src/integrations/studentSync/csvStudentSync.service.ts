import path from 'node:path';
import type { AcademicStatus, RegistrationStatus, StudentCategory } from '@prisma/client';
import { parse as parseCsvSync } from 'csv-parse/sync';
import ExcelJS from 'exceljs';
import { AppError } from '../../middleware/errorHandler.js';
import {
  computeYearLevel,
  inferEnrollmentFromStudentId,
  normalizeAcademicKey,
  normalizeStudentId,
  parseAdmissionYearStart,
} from '../portalVerification/portalMapper.js';
import type { UpsertStudentInput } from './studentSync.interface.js';

export { PrismaStudentSyncService, studentSyncService } from './prismaStudentSync.service.js';

export const MAX_IMPORT_ROWS = 5_000;

export interface ParsedSpreadsheetRow {
  rowNumber: number;
  values: Record<string, string>;
}

export interface ParsedSpreadsheetResult {
  format: 'csv' | 'xlsx';
  headers: string[];
  rows: ParsedSpreadsheetRow[];
}

export interface ImportRowError {
  rowNumber: number;
  column: string;
  value: string;
  reason: string;
  identifier?: string;
}

export interface StudentImportLookupContext {
  colleges: Array<{
    id: string;
    code: string;
    name: string;
    aliases: string[];
    programDurationYears: number;
    isDivision: boolean;
    isActive: boolean;
  }>;
  departments: Array<{
    id: string;
    code: string;
    name: string;
    aliases: string[];
    collegeId: string;
    programDurationYears: number | null;
    isActive: boolean;
  }>;
  advanceMonth?: number;
  now?: Date;
}

export interface ValidatedStudentImportRow extends UpsertStudentInput {
  rowNumber: number;
  collegeCode: string;
  deptCode: string | null;
}

export interface HoldImportLookupContext {
  students: Array<{
    id: string;
    studentId: string;
    fullName: string;
  }>;
  serviceUnits: Array<{
    id: string;
    code: string;
    name: string;
    isDormitory: boolean;
    isActive: boolean;
  }>;
}

export interface ValidatedHoldImportRow {
  rowNumber: number;
  studentRecordId: string;
  studentId: string;
  studentName: string;
  serviceUnitId: string;
  serviceUnitCode: string;
  isDormitory: boolean;
  reason: string;
  amountEtb: number | null;
  replacementItem: string | null;
}

const STUDENT_HEADER_ALIASES: Record<string, keyof StudentCanonicalRow> = {
  studentid: 'studentId',
  id: 'studentId',
  universityid: 'studentId',
  univid: 'studentId',
  fullname: 'fullName',
  name: 'fullName',
  studentname: 'fullName',
  collegecode: 'collegeCode',
  college: 'collegeCode',
  collegename: 'collegeCode',
  schoolcode: 'collegeCode',
  school: 'collegeCode',
  deptcode: 'deptCode',
  departmentcode: 'deptCode',
  department: 'deptCode',
  dept: 'deptCode',
  deptname: 'deptCode',
  departmentname: 'deptCode',
  category: 'category',
  studentcategory: 'category',
  programtype: 'category',
  yearlevel: 'yearLevel',
  year: 'yearLevel',
  level: 'yearLevel',
  admissionyearstart: 'admissionYearStart',
  admissionyear: 'admissionYearStart',
  batch: 'admissionYearStart',
  cohort: 'admissionYearStart',
  isdormresident: 'isDormResident',
  dormresident: 'isDormResident',
  dorm: 'isDormResident',
  isdorm: 'isDormResident',
  academicstatus: 'academicStatus',
  status: 'academicStatus',
  registrationstatus: 'registrationStatus',
  regstatus: 'registrationStatus',
};

interface StudentCanonicalRow {
  studentId?: string;
  fullName?: string;
  collegeCode?: string;
  deptCode?: string;
  category?: string;
  yearLevel?: string;
  admissionYearStart?: string;
  isDormResident?: string;
  academicStatus?: string;
  registrationStatus?: string;
}

const HOLD_HEADER_ALIASES: Record<string, keyof HoldCanonicalRow> = {
  studentid: 'studentId',
  id: 'studentId',
  universityid: 'studentId',
  univid: 'studentId',
  serviceunitcode: 'serviceUnitCode',
  serviceunit: 'serviceUnitCode',
  unitcode: 'serviceUnitCode',
  unit: 'serviceUnitCode',
  serviceunitname: 'serviceUnitCode',
  reason: 'reason',
  holdreason: 'reason',
  description: 'reason',
  amountetb: 'amountEtb',
  amount: 'amountEtb',
  fine: 'amountEtb',
  fineetb: 'amountEtb',
  replacementitem: 'replacementItem',
  replacement: 'replacementItem',
  item: 'replacementItem',
};

interface HoldCanonicalRow {
  studentId?: string;
  serviceUnitCode?: string;
  reason?: string;
  amountEtb?: string;
  replacementItem?: string;
}

function normalizeHeaderKey(header: string): string {
  return header
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
}

function isZipMagicBytes(buffer: Buffer): boolean {
  return buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b;
}

function extractExcelCellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value).trim();
  if (value instanceof Date) return value.toISOString();

  if (typeof value === 'object') {
    if ('richText' in value && Array.isArray(value.richText)) {
      return value.richText
        .map((part) => part.text ?? '')
        .join('')
        .trim();
    }
    if ('result' in value && value.result !== undefined && value.result !== null) {
      return String(value.result).trim();
    }
    if ('text' in value && typeof value.text === 'string') {
      return value.text.trim();
    }
    if ('hyperlink' in value && typeof value.hyperlink === 'string') {
      return value.hyperlink.trim();
    }
  }

  return String(value).trim();
}

function buildMappedRows(
  rawHeaders: string[],
  rawDataRows: Array<{ rowNumber: number; cells: string[] }>,
  aliasMap: Record<string, string>,
): { canonicalHeaders: Set<string>; rows: ParsedSpreadsheetRow[] } {
  const canonicalHeaders = new Set<string>();
  const columnTargets: Array<string | null> = rawHeaders.map((header) => {
    const mapped = aliasMap[normalizeHeaderKey(header)] ?? null;
    if (mapped) canonicalHeaders.add(mapped);
    return mapped;
  });

  const rows: ParsedSpreadsheetRow[] = [];
  for (const rawRow of rawDataRows) {
    const values: Record<string, string> = {};
    let hasAnyValue = false;

    for (let i = 0; i < columnTargets.length; i += 1) {
      const target = columnTargets[i];
      if (!target) continue;
      const cellValue = (rawRow.cells[i] ?? '').trim();
      if (cellValue.length > 0) hasAnyValue = true;
      if (!(target in values) || cellValue.length > 0) {
        values[target] = cellValue;
      }
    }

    if (hasAnyValue) {
      rows.push({ rowNumber: rawRow.rowNumber, values });
    }
  }

  return { canonicalHeaders, rows };
}

/**
 * Parses an uploaded `.csv` or `.xlsx` buffer into normalized row records with 1-based line/row numbers.
 */
export async function parseSpreadsheetBuffer(
  buffer: Buffer,
  originalFilename: string,
): Promise<{
  format: 'csv' | 'xlsx';
  rawHeaders: string[];
  rawRows: Array<{ rowNumber: number; cells: string[] }>;
}> {
  if (!buffer || buffer.length === 0) {
    throw new AppError(400, 'EMPTY_FILE', 'Uploaded file is empty');
  }

  const ext = path.extname(originalFilename).toLowerCase();
  if (ext !== '.csv' && ext !== '.xlsx') {
    throw new AppError(
      400,
      'UNSUPPORTED_FILE_FORMAT',
      'Only .csv and .xlsx files are supported for bulk imports',
    );
  }

  if (ext === '.xlsx') {
    if (!isZipMagicBytes(buffer)) {
      throw new AppError(
        400,
        'INVALID_SPREADSHEET',
        'File content is not a valid .xlsx Excel workbook',
      );
    }

    const workbook = new ExcelJS.Workbook();
    try {
      await workbook.xlsx.load(buffer as unknown as Parameters<typeof workbook.xlsx.load>[0]);
    } catch {
      throw new AppError(
        400,
        'INVALID_SPREADSHEET',
        'Could not parse .xlsx workbook. Ensure the file is not corrupted or password-protected.',
      );
    }

    const sheet = workbook.worksheets[0];
    if (!sheet || sheet.rowCount < 1) {
      throw new AppError(400, 'EMPTY_SPREADSHEET', 'The uploaded Excel worksheet is empty');
    }

    const headerRow = sheet.getRow(1);
    const maxCol = Math.max(headerRow.cellCount, sheet.columnCount);
    const rawHeaders: string[] = [];
    for (let c = 1; c <= maxCol; c += 1) {
      rawHeaders.push(extractExcelCellText(headerRow.getCell(c).value));
    }

    if (rawHeaders.every((h) => h.length === 0)) {
      throw new AppError(400, 'MISSING_HEADERS', 'Header row (row 1) is empty');
    }

    const rawRows: Array<{ rowNumber: number; cells: string[] }> = [];
    for (let r = 2; r <= sheet.rowCount; r += 1) {
      const row = sheet.getRow(r);
      const cells: string[] = [];
      let nonEmpty = false;
      for (let c = 1; c <= maxCol; c += 1) {
        const text = extractExcelCellText(row.getCell(c).value);
        if (text.length > 0) nonEmpty = true;
        cells.push(text);
      }
      if (nonEmpty) {
        rawRows.push({ rowNumber: r, cells });
      }
    }

    if (rawRows.length === 0) {
      throw new AppError(400, 'NO_DATA_ROWS', 'The spreadsheet contains headers but no data rows');
    }

    if (rawRows.length > MAX_IMPORT_ROWS) {
      throw new AppError(
        400,
        'TOO_MANY_ROWS',
        `Import exceeds the maximum of ${MAX_IMPORT_ROWS} rows per upload`,
      );
    }

    return { format: 'xlsx', rawHeaders, rawRows };
  }

  // CSV parsing
  if (buffer.includes(0)) {
    throw new AppError(400, 'INVALID_CSV', 'CSV file appears to contain binary content');
  }

  const text = buffer.toString('utf8').replace(/^\uFEFF/, '');
  let records: Array<{ record: string[]; info: { lines: number } }>;
  try {
    records = parseCsvSync(text, {
      bom: true,
      skip_empty_lines: true,
      trim: true,
      relax_column_count: true,
      info: true,
    }) as unknown as Array<{ record: string[]; info: { lines: number } }>;
  } catch (err) {
    const reason = err instanceof Error ? err.message : 'Malformed CSV syntax';
    throw new AppError(400, 'INVALID_CSV', `Could not parse CSV file: ${reason}`);
  }

  if (records.length === 0) {
    throw new AppError(400, 'EMPTY_FILE', 'Uploaded CSV file is empty');
  }

  const rawHeaders = records[0]!.record.map((cell) => String(cell ?? '').trim());
  if (rawHeaders.every((h) => h.length === 0)) {
    throw new AppError(400, 'MISSING_HEADERS', 'CSV header row is empty');
  }

  const rawRows: Array<{ rowNumber: number; cells: string[] }> = [];
  for (let idx = 1; idx < records.length; idx += 1) {
    const entry = records[idx]!;
    const cells = entry.record.map((cell) => String(cell ?? '').trim());
    if (cells.some((c) => c.length > 0)) {
      rawRows.push({ rowNumber: entry.info.lines, cells });
    }
  }

  if (rawRows.length === 0) {
    throw new AppError(400, 'NO_DATA_ROWS', 'The CSV contains headers but no data rows');
  }

  if (rawRows.length > MAX_IMPORT_ROWS) {
    throw new AppError(
      400,
      'TOO_MANY_ROWS',
      `Import exceeds the maximum of ${MAX_IMPORT_ROWS} rows per upload`,
    );
  }

  return { format: 'csv', rawHeaders, rawRows };
}

function parseBooleanCell(raw: string): boolean | null {
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'true' || normalized === 'yes' || normalized === '1' || normalized === 'y') {
    return true;
  }
  if (normalized === 'false' || normalized === 'no' || normalized === '0' || normalized === 'n') {
    return false;
  }
  return null;
}

const VALID_CATEGORIES = new Set<StudentCategory>(['REGULAR', 'EXTENSION', 'POSTGRADUATE', 'PHD']);

const VALID_ACADEMIC_STATUSES = new Set<AcademicStatus>([
  'ACTIVE',
  'GRADUATING',
  'DISMISSED',
  'WITHDRAWN',
  'CLEARED_GRADUATED',
]);

const VALID_REGISTRATION_STATUSES = new Set<RegistrationStatus>([
  'ON_CAMPUS',
  'OFF_CAMPUS',
  'GRADUATED',
  'GRADUATING',
  'WITHDRAWN',
  'DISMISSED',
  'UNKNOWN',
]);

function normalizeEnumCell(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
}

export function validateStudentImportData(
  parsed: { rawHeaders: string[]; rawRows: Array<{ rowNumber: number; cells: string[] }> },
  context: StudentImportLookupContext,
): {
  totalRows: number;
  validRows: ValidatedStudentImportRow[];
  errors: ImportRowError[];
} {
  const { canonicalHeaders, rows } = buildMappedRows(
    parsed.rawHeaders,
    parsed.rawRows,
    STUDENT_HEADER_ALIASES,
  );

  const requiredColumns: Array<keyof StudentCanonicalRow> = [
    'studentId',
    'fullName',
    'collegeCode',
  ];
  const missingColumns = requiredColumns.filter((col) => !canonicalHeaders.has(col));
  if (!canonicalHeaders.has('yearLevel') && !canonicalHeaders.has('admissionYearStart')) {
    missingColumns.push('yearLevel');
  }
  if (missingColumns.length > 0) {
    throw new AppError(
      400,
      'MISSING_REQUIRED_COLUMNS',
      `Missing required column(s): ${missingColumns.join(', ')}`,
      { missingColumns },
    );
  }

  const seenStudentIds = new Map<string, number>();
  const validRows: ValidatedStudentImportRow[] = [];
  const errors: ImportRowError[] = [];

  for (const row of rows) {
    const rawStudentId = row.values.studentId ?? '';
    const rawFullName = row.values.fullName ?? '';
    const rawCollege = row.values.collegeCode ?? '';
    const rawDept = row.values.deptCode ?? '';
    const rawCategory = row.values.category ?? '';
    const rawYearLevel = row.values.yearLevel ?? '';
    const rawAdmissionYear = row.values.admissionYearStart ?? '';
    const rawDorm = row.values.isDormResident ?? '';
    const rawAcademicStatus = row.values.academicStatus ?? '';
    const rawRegistrationStatus = row.values.registrationStatus ?? '';

    const normalizedId = normalizeStudentId(rawStudentId);
    const identifier = normalizedId || `Row ${row.rowNumber}`;
    let rowHasError = false;

    const addError = (column: string, value: string, reason: string) => {
      rowHasError = true;
      errors.push({
        rowNumber: row.rowNumber,
        column,
        value,
        reason,
        identifier,
      });
    };

    if (!normalizedId || normalizedId.length < 3 || normalizedId.length > 50) {
      addError('studentId', rawStudentId, 'Student ID must be between 3 and 50 characters');
    } else if (seenStudentIds.has(normalizedId)) {
      addError(
        'studentId',
        rawStudentId,
        `Duplicate studentId in file (first appeared at row ${seenStudentIds.get(normalizedId)})`,
      );
    } else {
      seenStudentIds.set(normalizedId, row.rowNumber);
    }

    const cleanedName = rawFullName.trim().replace(/\s+/g, ' ');
    if (cleanedName.length < 2 || cleanedName.length > 150) {
      addError('fullName', rawFullName, 'Full name must be between 2 and 150 characters');
    }

    // Resolve college by exact code/name/aliases, then normalized academic key
    let matchedCollege: StudentImportLookupContext['colleges'][number] | undefined;
    if (!rawCollege) {
      addError('collegeCode', rawCollege, 'College code or name is required');
    } else {
      const lowerCollege = rawCollege.trim().toLowerCase();
      const normKey = normalizeAcademicKey(rawCollege);
      matchedCollege = context.colleges.find((c) => {
        const candidates = [c.code, c.name, ...c.aliases];
        return candidates.some(
          (cand) =>
            cand.trim().toLowerCase() === lowerCollege ||
            (normKey.length > 0 && normalizeAcademicKey(cand) === normKey),
        );
      });

      if (!matchedCollege) {
        addError('collegeCode', rawCollege, `Unknown college "${rawCollege}"`);
      } else if (!matchedCollege.isActive) {
        addError('collegeCode', rawCollege, `College "${matchedCollege.code}" is inactive`);
      }
    }

    // Resolve optional department
    let matchedDept: StudentImportLookupContext['departments'][number] | undefined;
    if (rawDept) {
      const lowerDept = rawDept.trim().toLowerCase();
      const normDeptKey = normalizeAcademicKey(rawDept);
      const matchesDept = (d: StudentImportLookupContext['departments'][number]) => {
        const candidates = [d.code, d.name, ...d.aliases];
        return candidates.some(
          (cand) =>
            cand.trim().toLowerCase() === lowerDept ||
            (normDeptKey.length > 0 && normalizeAcademicKey(cand) === normDeptKey),
        );
      };

      if (matchedCollege) {
        matchedDept = context.departments.find(
          (d) => d.collegeId === matchedCollege.id && matchesDept(d),
        );
        if (!matchedDept) {
          const otherCollegeDept = context.departments.find(matchesDept);
          if (otherCollegeDept) {
            addError(
              'deptCode',
              rawDept,
              `Department "${rawDept}" does not belong to college "${matchedCollege.code}"`,
            );
          } else {
            addError('deptCode', rawDept, `Unknown department "${rawDept}"`);
          }
        } else if (!matchedDept.isActive) {
          addError('deptCode', rawDept, `Department "${matchedDept.code}" is inactive`);
        }
      }
    }

    // Resolve category & dorm residency (infer from ID prefix unless overridden)
    const inferred = normalizedId
      ? inferEnrollmentFromStudentId(normalizedId)
      : { category: null, isDormResident: false };

    let resolvedCategory: StudentCategory | null = null;
    if (rawCategory) {
      const candidate = normalizeEnumCell(rawCategory) as StudentCategory;
      if (VALID_CATEGORIES.has(candidate)) {
        resolvedCategory = candidate;
      } else {
        addError(
          'category',
          rawCategory,
          'Category must be one of REGULAR, EXTENSION, POSTGRADUATE, PHD',
        );
      }
    } else if (inferred.category) {
      resolvedCategory = inferred.category;
    } else {
      addError(
        'category',
        rawCategory,
        'Category is required when Student ID prefix does not start with UGR or PGR',
      );
    }

    let resolvedDorm = inferred.isDormResident;
    if (rawDorm) {
      const parsedDorm = parseBooleanCell(rawDorm);
      if (parsedDorm === null) {
        addError('isDormResident', rawDorm, 'isDormResident must be true/false or yes/no');
      } else {
        resolvedDorm = parsedDorm;
      }
    }

    // Resolve admission year
    let resolvedAdmissionYear: number | null | undefined = undefined;
    if (rawAdmissionYear) {
      const parsedYear = parseAdmissionYearStart(rawAdmissionYear);
      if (parsedYear === null || parsedYear < 1990 || parsedYear > 2100) {
        addError(
          'admissionYearStart',
          rawAdmissionYear,
          'Invalid admissionYearStart (expected year like 2023 or batch like 2023/2024)',
        );
      } else {
        resolvedAdmissionYear = parsedYear;
      }
    }

    // Resolve academic status
    let resolvedAcademicStatus: AcademicStatus = 'ACTIVE';
    if (rawAcademicStatus) {
      const candidate = normalizeEnumCell(rawAcademicStatus) as AcademicStatus;
      if (VALID_ACADEMIC_STATUSES.has(candidate)) {
        resolvedAcademicStatus = candidate;
      } else {
        addError(
          'academicStatus',
          rawAcademicStatus,
          'academicStatus must be ACTIVE, GRADUATING, DISMISSED, WITHDRAWN, or CLEARED_GRADUATED',
        );
      }
    }

    // Resolve registration status
    let resolvedRegistrationStatus: RegistrationStatus | null | undefined = undefined;
    if (rawRegistrationStatus) {
      const candidate = normalizeEnumCell(rawRegistrationStatus) as RegistrationStatus;
      if (VALID_REGISTRATION_STATUSES.has(candidate)) {
        resolvedRegistrationStatus = candidate;
      } else {
        addError(
          'registrationStatus',
          rawRegistrationStatus,
          'registrationStatus must be ON_CAMPUS, OFF_CAMPUS, GRADUATED, GRADUATING, WITHDRAWN, DISMISSED, or UNKNOWN',
        );
      }
    }

    // Resolve yearLevel (explicit 1..10 or computed from admissionYearStart)
    let resolvedYearLevel: number | null = null;
    if (rawYearLevel) {
      const parsed = Number(rawYearLevel);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 10) {
        addError('yearLevel', rawYearLevel, 'yearLevel must be a whole number between 1 and 10');
      } else {
        resolvedYearLevel = parsed;
      }
    } else if (resolvedAdmissionYear) {
      const duration =
        matchedDept?.programDurationYears ?? matchedCollege?.programDurationYears ?? 4;
      const computed = computeYearLevel({
        admissionYearStart: resolvedAdmissionYear,
        programDurationYears: duration,
        registrationStatus: resolvedRegistrationStatus ?? 'ON_CAMPUS',
        advanceMonth: context.advanceMonth,
        now: context.now,
      });
      if (computed.yearLevel !== null) {
        resolvedYearLevel = computed.yearLevel;
      } else {
        addError('yearLevel', rawYearLevel, 'Could not determine yearLevel from admission year');
      }
    } else {
      addError('yearLevel', rawYearLevel, 'yearLevel is required');
    }

    if (!rowHasError && matchedCollege && resolvedCategory && resolvedYearLevel !== null) {
      validRows.push({
        rowNumber: row.rowNumber,
        studentId: normalizedId,
        fullName: cleanedName,
        category: resolvedCategory,
        yearLevel: resolvedYearLevel,
        collegeId: matchedCollege.id,
        collegeCode: matchedCollege.code,
        deptId: matchedDept ? matchedDept.id : null,
        deptCode: matchedDept ? matchedDept.code : null,
        hasJoinedDepartment: Boolean(matchedDept),
        isDormResident: resolvedDorm,
        academicStatus: resolvedAcademicStatus,
        ...(resolvedAdmissionYear !== undefined
          ? { admissionYearStart: resolvedAdmissionYear }
          : {}),
        ...(resolvedRegistrationStatus !== undefined
          ? { registrationStatus: resolvedRegistrationStatus }
          : {}),
      });
    }
  }

  return {
    totalRows: rows.length,
    validRows,
    errors,
  };
}

export function validateHoldImportData(
  parsed: { rawHeaders: string[]; rawRows: Array<{ rowNumber: number; cells: string[] }> },
  context: HoldImportLookupContext,
): {
  totalRows: number;
  validRows: ValidatedHoldImportRow[];
  errors: ImportRowError[];
} {
  const { canonicalHeaders, rows } = buildMappedRows(
    parsed.rawHeaders,
    parsed.rawRows,
    HOLD_HEADER_ALIASES,
  );

  const requiredColumns: Array<keyof HoldCanonicalRow> = ['studentId', 'serviceUnitCode', 'reason'];
  const missingColumns = requiredColumns.filter((col) => !canonicalHeaders.has(col));
  if (missingColumns.length > 0) {
    throw new AppError(
      400,
      'MISSING_REQUIRED_COLUMNS',
      `Missing required column(s): ${missingColumns.join(', ')}`,
      { missingColumns },
    );
  }

  const studentById = new Map(context.students.map((s) => [normalizeStudentId(s.studentId), s]));

  const seenHolds = new Map<string, number>();
  const validRows: ValidatedHoldImportRow[] = [];
  const errors: ImportRowError[] = [];

  for (const row of rows) {
    const rawStudentId = row.values.studentId ?? '';
    const rawUnit = row.values.serviceUnitCode ?? '';
    const rawReason = row.values.reason ?? '';
    const rawAmount = row.values.amountEtb ?? '';
    const rawReplacement = row.values.replacementItem ?? '';

    const normalizedId = normalizeStudentId(rawStudentId);
    const identifier = normalizedId || `Row ${row.rowNumber}`;
    let rowHasError = false;

    const addError = (column: string, value: string, reason: string) => {
      rowHasError = true;
      errors.push({
        rowNumber: row.rowNumber,
        column,
        value,
        reason,
        identifier,
      });
    };

    const matchedStudent = normalizedId ? studentById.get(normalizedId) : undefined;
    if (!normalizedId || normalizedId.length < 3) {
      addError('studentId', rawStudentId, 'Student ID is required');
    } else if (!matchedStudent) {
      addError(
        'studentId',
        rawStudentId,
        `Student "${normalizedId}" was not found in the SCEMS roster. Import students first.`,
      );
    }

    let matchedUnit: HoldImportLookupContext['serviceUnits'][number] | undefined;
    if (!rawUnit) {
      addError('serviceUnitCode', rawUnit, 'serviceUnitCode is required');
    } else {
      const lowerUnit = rawUnit.trim().toLowerCase();
      matchedUnit = context.serviceUnits.find(
        (u) =>
          u.code.trim().toLowerCase() === lowerUnit || u.name.trim().toLowerCase() === lowerUnit,
      );
      if (!matchedUnit) {
        addError('serviceUnitCode', rawUnit, `Unknown service unit "${rawUnit}"`);
      } else if (!matchedUnit.isActive) {
        addError('serviceUnitCode', rawUnit, `Service unit "${matchedUnit.code}" is inactive`);
      }
    }

    const cleanedReason = rawReason.trim().replace(/\s+/g, ' ');
    if (cleanedReason.length < 3 || cleanedReason.length > 500) {
      addError('reason', rawReason, 'Reason must be between 3 and 500 characters');
    }

    let parsedAmount: number | null = null;
    if (rawAmount) {
      const validDecimalPattern = /^\d+(\.\d{1,2})?$/;
      const numeric = Number(rawAmount);
      if (
        !validDecimalPattern.test(rawAmount) ||
        !Number.isFinite(numeric) ||
        numeric < 0 ||
        numeric > 99_999_999.99
      ) {
        addError(
          'amountEtb',
          rawAmount,
          'amountEtb must be a non-negative number with up to 2 decimal places',
        );
      } else {
        parsedAmount = numeric;
      }
    }

    // BR-08: Dormitory holds are settled physically, never with monetary fines
    if (matchedUnit?.isDormitory && parsedAmount !== null) {
      addError(
        'amountEtb',
        rawAmount,
        'Dormitory holds cannot specify a monetary fine (BR-08); use replacementItem instead',
      );
    }

    const cleanedReplacement = rawReplacement.trim();
    if (cleanedReplacement.length > 200) {
      addError('replacementItem', rawReplacement, 'replacementItem cannot exceed 200 characters');
    }

    if (matchedStudent && matchedUnit && cleanedReason.length >= 3) {
      const dedupeKey = `${matchedStudent.id}::${matchedUnit.id}::${cleanedReason.toLowerCase()}`;
      if (seenHolds.has(dedupeKey)) {
        addError(
          'reason',
          cleanedReason,
          `Duplicate hold for same student, unit, and reason (first appeared at row ${seenHolds.get(dedupeKey)})`,
        );
      } else {
        seenHolds.set(dedupeKey, row.rowNumber);
      }
    }

    if (!rowHasError && matchedStudent && matchedUnit) {
      validRows.push({
        rowNumber: row.rowNumber,
        studentRecordId: matchedStudent.id,
        studentId: matchedStudent.studentId,
        studentName: matchedStudent.fullName,
        serviceUnitId: matchedUnit.id,
        serviceUnitCode: matchedUnit.code,
        isDormitory: matchedUnit.isDormitory,
        reason: cleanedReason,
        amountEtb: parsedAmount,
        replacementItem: cleanedReplacement || null,
      });
    }
  }

  return {
    totalRows: rows.length,
    validRows,
    errors,
  };
}
