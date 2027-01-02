import type { Request } from 'express';
import { prisma } from '../../config/db.js';
import { env } from '../../config/env.js';
import { normalizeStudentId } from '../../integrations/portalVerification/portalMapper.js';
import {
  parseSpreadsheetBuffer,
  studentSyncService,
  validateHoldImportData,
  validateStudentImportData,
} from '../../integrations/studentSync/csvStudentSync.service.js';
import { AppError } from '../../middleware/errorHandler.js';
import type { AuthenticatedUser } from '../../types/express.js';
import { recordAudit } from '../audit/audit.service.js';
import type { CommitImportBodyInput } from './imports.validation.js';

const BULK_TX_OPTIONS = {
  maxWait: 10_000,
  timeout: 60_000,
} as const;

function assertUploadedFile(file?: Express.Multer.File): Express.Multer.File {
  if (!file) {
    throw new AppError(
      400,
      'FILE_REQUIRED',
      'Please attach a .csv or .xlsx file under field "file"',
    );
  }
  return file;
}

async function loadStudentImportContext() {
  const [colleges, departments] = await Promise.all([
    prisma.college.findMany({
      select: {
        id: true,
        code: true,
        name: true,
        aliases: true,
        programDurationYears: true,
        isDivision: true,
        isActive: true,
      },
    }),
    prisma.department.findMany({
      select: {
        id: true,
        code: true,
        name: true,
        aliases: true,
        collegeId: true,
        programDurationYears: true,
        isActive: true,
      },
    }),
  ]);

  return {
    colleges,
    departments,
    advanceMonth: env.ACADEMIC_YEAR_ADVANCE_MONTH,
  };
}

async function loadHoldImportContext(rawRows: Array<{ cells: string[] }>, rawHeaders: string[]) {
  const idIndex = rawHeaders.findIndex((h) => {
    const key = h
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '');
    return key === 'studentid' || key === 'id' || key === 'universityid' || key === 'univid';
  });

  const candidateIds =
    idIndex >= 0
      ? Array.from(
          new Set(
            rawRows
              .map((r) => normalizeStudentId(r.cells[idIndex] ?? ''))
              .filter((id) => id.length > 0),
          ),
        )
      : [];

  const [students, serviceUnits] = await Promise.all([
    candidateIds.length > 0
      ? prisma.student.findMany({
          where: {
            studentId: {
              in: candidateIds,
              mode: 'insensitive',
            },
          },
          select: {
            id: true,
            studentId: true,
            fullName: true,
          },
        })
      : Promise.resolve([]),
    prisma.serviceUnit.findMany({
      select: {
        id: true,
        code: true,
        name: true,
        isDormitory: true,
        isActive: true,
      },
    }),
  ]);

  return { students, serviceUnits };
}

export async function previewStudentsImport(fileInput?: Express.Multer.File) {
  const file = assertUploadedFile(fileInput);
  const parsed = await parseSpreadsheetBuffer(file.buffer, file.originalname);
  const context = await loadStudentImportContext();
  const result = validateStudentImportData(parsed, context);

  return {
    importType: 'STUDENTS' as const,
    fileName: file.originalname,
    format: parsed.format,
    totalRows: result.totalRows,
    validCount: result.validRows.length,
    invalidCount: result.errors.length,
    errors: result.errors,
    sampleValidRows: result.validRows.slice(0, 10).map((row) => ({
      rowNumber: row.rowNumber,
      studentId: row.studentId,
      fullName: row.fullName,
      collegeCode: row.collegeCode,
      deptCode: row.deptCode,
      category: row.category,
      yearLevel: row.yearLevel,
      isDormResident: row.isDormResident,
      academicStatus: row.academicStatus,
    })),
  };
}

export async function commitStudentsImport(
  actor: AuthenticatedUser,
  fileInput: Express.Multer.File | undefined,
  options: CommitImportBodyInput,
  req: Request,
) {
  const file = assertUploadedFile(fileInput);
  const parsed = await parseSpreadsheetBuffer(file.buffer, file.originalname);
  const context = await loadStudentImportContext();
  const result = validateStudentImportData(parsed, context);

  if (result.errors.length > 0 && !options.skipInvalid) {
    throw new AppError(
      400,
      'IMPORT_VALIDATION_FAILED',
      `Import contains ${result.errors.length} invalid row(s). Fix them or enable skipInvalid to import valid rows only.`,
      result.errors,
    );
  }

  if (result.validRows.length === 0) {
    throw new AppError(
      400,
      'NO_VALID_ROWS',
      'No valid student rows found to import.',
      result.errors,
    );
  }

  const counts = await prisma.$transaction(async (tx) => {
    const upsertSummary = await studentSyncService.upsertStudentsBatch(result.validRows, tx);

    await recordAudit(tx, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'STUDENTS_BULK_IMPORTED',
      entityType: 'STUDENT_IMPORT',
      entityId: file.originalname,
      newValue: {
        fileName: file.originalname,
        totalRows: result.totalRows,
        validCount: result.validRows.length,
        skippedInvalidCount: result.errors.length,
        created: upsertSummary.created,
        updated: upsertSummary.updated,
      },
      req,
    });

    return upsertSummary;
  }, BULK_TX_OPTIONS);

  return {
    importType: 'STUDENTS' as const,
    fileName: file.originalname,
    totalRows: result.totalRows,
    validCount: result.validRows.length,
    skippedInvalidCount: result.errors.length,
    created: counts.created,
    updated: counts.updated,
  };
}

export async function previewHoldsImport(fileInput?: Express.Multer.File) {
  const file = assertUploadedFile(fileInput);
  const parsed = await parseSpreadsheetBuffer(file.buffer, file.originalname);
  const context = await loadHoldImportContext(parsed.rawRows, parsed.rawHeaders);
  const result = validateHoldImportData(parsed, context);

  return {
    importType: 'HOLDS' as const,
    fileName: file.originalname,
    format: parsed.format,
    totalRows: result.totalRows,
    validCount: result.validRows.length,
    invalidCount: result.errors.length,
    errors: result.errors,
    sampleValidRows: result.validRows.slice(0, 10).map((row) => ({
      rowNumber: row.rowNumber,
      studentId: row.studentId,
      studentName: row.studentName,
      serviceUnitCode: row.serviceUnitCode,
      reason: row.reason,
      amountEtb: row.amountEtb !== null ? row.amountEtb.toFixed(2) : null,
      replacementItem: row.replacementItem,
    })),
  };
}

export async function commitHoldsImport(
  actor: AuthenticatedUser,
  fileInput: Express.Multer.File | undefined,
  options: CommitImportBodyInput,
  req: Request,
) {
  const file = assertUploadedFile(fileInput);
  const parsed = await parseSpreadsheetBuffer(file.buffer, file.originalname);
  const context = await loadHoldImportContext(parsed.rawRows, parsed.rawHeaders);
  const result = validateHoldImportData(parsed, context);

  if (result.errors.length > 0 && !options.skipInvalid) {
    throw new AppError(
      400,
      'IMPORT_VALIDATION_FAILED',
      `Import contains ${result.errors.length} invalid row(s). Fix them or enable skipInvalid to import valid rows only.`,
      result.errors,
    );
  }

  if (result.validRows.length === 0) {
    throw new AppError(400, 'NO_VALID_ROWS', 'No valid hold rows found to import.', result.errors);
  }

  const counts = await prisma.$transaction(async (tx) => {
    const studentRecordIds = Array.from(new Set(result.validRows.map((r) => r.studentRecordId)));
    const serviceUnitIds = Array.from(new Set(result.validRows.map((r) => r.serviceUnitId)));

    const existingOpenHolds = await tx.studentHold.findMany({
      where: {
        isResolved: false,
        studentId: { in: studentRecordIds },
        serviceUnitId: { in: serviceUnitIds },
      },
      select: {
        id: true,
        studentId: true,
        serviceUnitId: true,
        reason: true,
      },
    });

    const existingHoldMap = new Map(
      existingOpenHolds.map((h) => [
        `${h.studentId}::${h.serviceUnitId}::${h.reason.trim().replace(/\s+/g, ' ').toLowerCase()}`,
        h.id,
      ]),
    );

    const toCreate: Array<{
      studentId: string;
      serviceUnitId: string;
      reason: string;
      amountEtb: number | null;
      replacementItem: string | null;
      createdById: string;
    }> = [];
    let updated = 0;

    for (const row of result.validRows) {
      const key = `${row.studentRecordId}::${row.serviceUnitId}::${row.reason.toLowerCase()}`;
      const existingHoldId = existingHoldMap.get(key);

      if (existingHoldId) {
        await tx.studentHold.update({
          where: { id: existingHoldId },
          data: {
            amountEtb: row.amountEtb,
            replacementItem: row.replacementItem,
          },
        });
        updated += 1;
      } else {
        toCreate.push({
          studentId: row.studentRecordId,
          serviceUnitId: row.serviceUnitId,
          reason: row.reason,
          amountEtb: row.amountEtb,
          replacementItem: row.replacementItem,
          createdById: actor.id,
        });
      }
    }

    if (toCreate.length > 0) {
      await tx.studentHold.createMany({ data: toCreate });
    }

    await recordAudit(tx, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'HOLDS_BULK_IMPORTED',
      entityType: 'HOLD_IMPORT',
      entityId: file.originalname,
      newValue: {
        fileName: file.originalname,
        totalRows: result.totalRows,
        validCount: result.validRows.length,
        skippedInvalidCount: result.errors.length,
        created: toCreate.length,
        updated,
      },
      req,
    });

    return { created: toCreate.length, updated };
  }, BULK_TX_OPTIONS);

  return {
    importType: 'HOLDS' as const,
    fileName: file.originalname,
    totalRows: result.totalRows,
    validCount: result.validRows.length,
    skippedInvalidCount: result.errors.length,
    created: counts.created,
    updated: counts.updated,
  };
}
