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
  return value.trim().toUpperCase();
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
    const client = tx ?? this.db;
    let created = 0;
    let updated = 0;
    const now = new Date();

    for (const row of rows) {
      const normalizedId = normalizeStudentId(row.studentId);
      const existing = await client.student.findUnique({
        where: { studentId: normalizedId },
        select: { id: true },
      });

      await client.student.upsert({
        where: { studentId: normalizedId },
        update: {
          fullName: row.fullName.trim(),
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
        create: {
          studentId: normalizedId,
          fullName: row.fullName.trim(),
          category: row.category,
          yearLevel: row.yearLevel,
          collegeId: row.collegeId,
          deptId: row.deptId,
          hasJoinedDepartment: row.hasJoinedDepartment,
          isDormResident: row.isDormResident,
          academicStatus: row.academicStatus,
          admissionYearStart: row.admissionYearStart ?? null,
          registrationStatus: row.registrationStatus ?? null,
          importedAt: now,
        },
      });

      if (existing) updated += 1;
      else created += 1;
    }

    return { created, updated };
  }
}

export const studentSyncService = new PrismaStudentSyncService();
