import type { AcademicStatus, Prisma, PrismaClient } from '@prisma/client';
import { prisma as defaultPrisma } from '../../config/db.js';
import type {
  StudentRecord,
  StudentSyncService,
  StudentVerificationResult,
  UpsertStudentInput,
} from './studentSync.interface.js';

function normalizeName(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

function normalizeStudentId(value: string): string {
  return value.trim().replace(/\s+/g, '').toUpperCase();
}

export class PrismaStudentSyncService implements StudentSyncService {
  constructor(private readonly db: PrismaClient = defaultPrisma) {}

  async verifyStudentIdentity(
    studentId: string,
    fullName: string,
  ): Promise<StudentVerificationResult> {
    const record = await this.getStudentByUniversityId(studentId);
    if (!record) {
      return { matched: false, reason: 'NOT_FOUND' };
    }

    if (normalizeName(record.fullName) !== normalizeName(fullName)) {
      return { matched: false, reason: 'NAME_MISMATCH' };
    }

    return { matched: true, student: record };
  }

  async getStudentByUniversityId(studentId: string): Promise<StudentRecord | null> {
    return this.db.student.findFirst({
      where: {
        studentId: {
          equals: normalizeStudentId(studentId),
          mode: 'insensitive',
        },
      },
    });
  }

  async getStudentById(id: string): Promise<StudentRecord | null> {
    return this.db.student.findUnique({ where: { id } });
  }

  async updateStudentExitStatus(
    id: string,
    update: { academicStatus: AcademicStatus; exitFlag?: boolean },
    tx?: Prisma.TransactionClient,
  ): Promise<StudentRecord> {
    const client = tx ?? this.db;
    return client.student.update({
      where: { id },
      data: {
        academicStatus: update.academicStatus,
        ...(update.exitFlag !== undefined ? { exitFlag: update.exitFlag } : {}),
      },
    });
  }

  async upsertStudentsBatch(
    rows: UpsertStudentInput[],
    tx?: Prisma.TransactionClient,
  ): Promise<{ created: number; updated: number }> {
    if (rows.length === 0) {
      return { created: 0, updated: 0 };
    }

    const client = tx ?? this.db;
    const now = new Date();
    const normalizedRows = rows.map((row) => ({
      ...row,
      normalizedId: normalizeStudentId(row.studentId),
      trimmedName: row.fullName.trim().replace(/\s+/g, ' '),
    }));

    const existingRecords = await client.student.findMany({
      where: {
        studentId: {
          in: normalizedRows.map((r) => r.normalizedId),
          mode: 'insensitive',
        },
      },
      select: { id: true, studentId: true },
    });

    const existingIdMap = new Map(
      existingRecords.map((record) => [normalizeStudentId(record.studentId), record.id]),
    );

    const toCreate: Prisma.StudentCreateManyInput[] = [];
    const toUpdate: Array<{ id: string; row: (typeof normalizedRows)[number] }> = [];

    for (const row of normalizedRows) {
      const existingId = existingIdMap.get(row.normalizedId);
      if (existingId) {
        toUpdate.push({ id: existingId, row });
      } else {
        toCreate.push({
          studentId: row.normalizedId,
          fullName: row.trimmedName,
          category: row.category,
          yearLevel: row.yearLevel,
          collegeId: row.collegeId,
          deptId: row.deptId,
          hasJoinedDepartment: row.hasJoinedDepartment,
          isDormResident: row.isDormResident,
          academicStatus: row.academicStatus,
          admissionYearStart: row.admissionYearStart ?? null,
          registrationStatus: row.registrationStatus ?? null,
          verificationSource: 'CSV_IMPORT',
          importedAt: now,
        });
      }
    }

    if (toCreate.length > 0) {
      await client.student.createMany({
        data: toCreate,
        skipDuplicates: true,
      });
    }

    for (const { id, row } of toUpdate) {
      await client.student.update({
        where: { id },
        data: {
          fullName: row.trimmedName,
          category: row.category,
          yearLevel: row.yearLevel,
          collegeId: row.collegeId,
          deptId: row.deptId,
          hasJoinedDepartment: row.hasJoinedDepartment,
          isDormResident: row.isDormResident,
          academicStatus: row.academicStatus,
          ...(row.admissionYearStart !== undefined
            ? { admissionYearStart: row.admissionYearStart }
            : {}),
          ...(row.registrationStatus !== undefined
            ? { registrationStatus: row.registrationStatus }
            : {}),
          importedAt: now,
        },
      });
    }

    return {
      created: toCreate.length,
      updated: toUpdate.length,
    };
  }
}

export const studentSyncService = new PrismaStudentSyncService();
