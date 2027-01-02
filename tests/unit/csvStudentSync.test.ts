import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import ExcelJS from 'exceljs';
import {
  parseSpreadsheetBuffer,
  validateHoldImportData,
  validateStudentImportData,
  type HoldImportLookupContext,
  type StudentImportLookupContext,
} from '../../src/integrations/studentSync/csvStudentSync.service.js';

const STUDENT_CONTEXT: StudentImportLookupContext = {
  colleges: [
    {
      id: 'col-coeec',
      code: 'CoEEC',
      name: 'College of Electrical Engineering and Computing',
      aliases: ['SoEEC'],
      programDurationYears: 5,
      isDivision: false,
      isActive: true,
    },
    {
      id: 'col-fpd',
      code: 'FPD',
      name: 'Freshman Programs Division',
      aliases: ['Freshman'],
      programDurationYears: 1,
      isDivision: true,
      isActive: true,
    },
    {
      id: 'col-old',
      code: 'OLD',
      name: 'Archived College',
      aliases: [],
      programDurationYears: 4,
      isDivision: false,
      isActive: false,
    },
  ],
  departments: [
    {
      id: 'dept-se',
      code: 'SE',
      name: 'Software Engineering',
      aliases: ['Software Eng'],
      collegeId: 'col-coeec',
      programDurationYears: null,
      isActive: true,
    },
    {
      id: 'dept-inactive',
      code: 'OLD_DEPT',
      name: 'Old Dept',
      aliases: [],
      collegeId: 'col-coeec',
      programDurationYears: null,
      isActive: false,
    },
  ],
  advanceMonth: 9,
  now: new Date('2026-12-30T00:00:00Z'),
};

const HOLD_CONTEXT: HoldImportLookupContext = {
  students: [
    { id: 'stu-1', studentId: 'UGR/10001/14', fullName: 'Abebe Kebede' },
    { id: 'stu-2', studentId: 'EXT/20001/15', fullName: 'Hanna Bekele' },
  ],
  serviceUnits: [
    {
      id: 'unit-lib',
      code: 'LIBRARY',
      name: 'Library (ASTULS)',
      isDormitory: false,
      isActive: true,
    },
    { id: 'unit-dorm', code: 'DORMITORY', name: 'Dormitory', isDormitory: true, isActive: true },
    {
      id: 'unit-old',
      code: 'OLD_UNIT',
      name: 'Archived Unit',
      isDormitory: false,
      isActive: false,
    },
  ],
};

describe('csvStudentSync.service — spreadsheet parser', () => {
  it('parses CSV with BOM, empty lines, and header aliases while keeping exact row numbers', async () => {
    const csv =
      '\uFEFFstudent_id,full_name,college,dept,year_level,is_dorm_resident\n' +
      '\n' +
      ' ugr/10001/14 ,Abebe Kebede Lemma,CoEEC,SE,5,false\n' +
      'EXT/20001/15,Hanna Bekele,SoEEC,Software Eng,4,\n';

    const parsed = await parseSpreadsheetBuffer(Buffer.from(csv, 'utf8'), 'roster.csv');
    assert.equal(parsed.format, 'csv');
    assert.equal(parsed.rawRows.length, 2);
    assert.equal(parsed.rawRows[0]?.rowNumber, 3);
    assert.equal(parsed.rawRows[1]?.rowNumber, 4);
  });

  it('parses genuine .xlsx Excel workbooks and rejects spoofed or unsupported files', async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Students');
    sheet.addRow(['studentId', 'fullName', 'collegeCode', 'deptCode', 'yearLevel']);
    sheet.addRow(['UGR/10003/18', 'Dawit Tesfaye', 'FPD', '', 1]);
    const xlsxBuffer = Buffer.from(await workbook.xlsx.writeBuffer());

    const parsed = await parseSpreadsheetBuffer(xlsxBuffer, 'freshmen.xlsx');
    assert.equal(parsed.format, 'xlsx');
    assert.equal(parsed.rawRows.length, 1);
    assert.equal(parsed.rawRows[0]?.rowNumber, 2);

    await assert.rejects(
      () => parseSpreadsheetBuffer(Buffer.from('not-a-zip-file'), 'fake.xlsx'),
      /not a valid .xlsx Excel workbook/,
    );
    await assert.rejects(
      () => parseSpreadsheetBuffer(Buffer.from('a,b\n1,2'), 'notes.txt'),
      /Only .csv and .xlsx files are supported/,
    );
  });
});

describe('csvStudentSync.service — student roster validation', () => {
  it('validates valid students, infers ID defaults, supports dorm overrides, and computes yearLevel', async () => {
    const csv = [
      'studentId,fullName,collegeCode,deptCode,category,yearLevel,admissionYearStart,isDormResident,academicStatus',
      'ugr/10001/14,Abebe Kebede,CoEEC,SE,,5,,false,GRADUATING',
      'UGR/10003/18,Dawit Tesfaye,Freshman,,,,2026/2027,,ACTIVE',
      'EXT/20001/15,Hanna Bekele,CoEEC,Software Eng,EXTENSION,4,,true,ACTIVE',
    ].join('\n');

    const parsed = await parseSpreadsheetBuffer(Buffer.from(csv, 'utf8'), 'students.csv');
    const result = validateStudentImportData(parsed, STUDENT_CONTEXT);

    assert.equal(result.totalRows, 3);
    assert.equal(result.errors.length, 0);
    assert.equal(result.validRows.length, 3);

    // Row 2: UGR inferred REGULAR, dorm explicitly overridden to false
    assert.equal(result.validRows[0]?.studentId, 'UGR/10001/14');
    assert.equal(result.validRows[0]?.category, 'REGULAR');
    assert.equal(result.validRows[0]?.isDormResident, false);
    assert.equal(result.validRows[0]?.hasJoinedDepartment, true);
    assert.equal(result.validRows[0]?.academicStatus, 'GRADUATING');

    // Row 3: Freshman Division pre-dept, yearLevel computed from 2026/2027 -> Year 1
    assert.equal(result.validRows[1]?.deptId, null);
    assert.equal(result.validRows[1]?.hasJoinedDepartment, false);
    assert.equal(result.validRows[1]?.yearLevel, 1);
    assert.equal(result.validRows[1]?.isDormResident, true);

    // Row 4: Extension student overridden to dorm resident = true
    assert.equal(result.validRows[2]?.category, 'EXTENSION');
    assert.equal(result.validRows[2]?.isDormResident, true);
  });

  it('reports row-level column errors for duplicates, bad orgs, and invalid fields', async () => {
    const csv = [
      'studentId,fullName,collegeCode,deptCode,category,yearLevel,isDormResident',
      'UGR/10001/14,Abebe Kebede,CoEEC,SE,,5,true',
      'UGR/10001/14,Duplicate Student,OLD,OLD_DEPT,,12,maybe',
      'EXT/90001/16,No Category,CoEEC,UNKNOWN_DEPT,,2,',
    ].join('\n');

    const parsed = await parseSpreadsheetBuffer(Buffer.from(csv, 'utf8'), 'bad-students.csv');
    const result = validateStudentImportData(parsed, STUDENT_CONTEXT);

    assert.equal(result.validRows.length, 1);
    assert.ok(result.errors.some((e) => e.rowNumber === 3 && e.column === 'studentId'));
    assert.ok(result.errors.some((e) => e.rowNumber === 3 && e.column === 'collegeCode'));
    assert.ok(result.errors.some((e) => e.rowNumber === 3 && e.column === 'yearLevel'));
    assert.ok(result.errors.some((e) => e.rowNumber === 3 && e.column === 'isDormResident'));
    assert.ok(result.errors.some((e) => e.rowNumber === 4 && e.column === 'deptCode'));
    assert.ok(result.errors.some((e) => e.rowNumber === 4 && e.column === 'category'));
  });

  it('fails fast when required header columns are missing', async () => {
    const csv = 'studentId,fullName\nUGR/10001/14,Abebe Kebede';
    const parsed = await parseSpreadsheetBuffer(Buffer.from(csv, 'utf8'), 'missing-cols.csv');
    assert.throws(
      () => validateStudentImportData(parsed, STUDENT_CONTEXT),
      /Missing required column/,
    );
  });
});

describe('csvStudentSync.service — initial holds validation (BR-08)', () => {
  it('validates valid library and dormitory physical-replacement holds', async () => {
    const csv = [
      'studentId,serviceUnitCode,reason,amountEtb,replacementItem',
      'ugr/10001/14,LIBRARY,Overdue reference book,125.50,',
      'UGR/10001/14,DORMITORY,Broken room key,,Standard brass room key',
    ].join('\n');

    const parsed = await parseSpreadsheetBuffer(Buffer.from(csv, 'utf8'), 'holds.csv');
    const result = validateHoldImportData(parsed, HOLD_CONTEXT);

    assert.equal(result.errors.length, 0);
    assert.equal(result.validRows.length, 2);
    assert.equal(result.validRows[0]?.amountEtb, 125.5);
    assert.equal(result.validRows[1]?.amountEtb, null);
    assert.equal(result.validRows[1]?.replacementItem, 'Standard brass room key');
  });

  it('rejects monetary fines on Dormitory holds (BR-08), missing students, and inactive units', async () => {
    const csv = [
      'studentId,serviceUnitCode,reason,amountEtb,replacementItem',
      'UGR/10001/14,DORMITORY,Broken chair,500,',
      'UGR/99999/14,OLD_UNIT,No,abc,',
      'EXT/20001/15,LIBRARY,Unreturned textbook,50,',
      'EXT/20001/15,LIBRARY,Unreturned textbook,50,',
    ].join('\n');

    const parsed = await parseSpreadsheetBuffer(Buffer.from(csv, 'utf8'), 'bad-holds.csv');
    const result = validateHoldImportData(parsed, HOLD_CONTEXT);

    assert.equal(result.validRows.length, 1);
    assert.ok(result.errors.some((e) => e.rowNumber === 2 && e.column === 'amountEtb'));
    assert.ok(result.errors.some((e) => e.rowNumber === 3 && e.column === 'studentId'));
    assert.ok(result.errors.some((e) => e.rowNumber === 3 && e.column === 'serviceUnitCode'));
    assert.ok(result.errors.some((e) => e.rowNumber === 3 && e.column === 'reason'));
    assert.ok(result.errors.some((e) => e.rowNumber === 3 && e.column === 'amountEtb'));
    assert.ok(result.errors.some((e) => e.rowNumber === 5 && e.column === 'reason'));
  });
});
