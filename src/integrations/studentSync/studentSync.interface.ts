import type {
  AcademicStatus,
  Prisma,
  RegistrationStatus,
  StudentCategory,
  StudentVerificationSource,
} from '@prisma/client';

export interface StudentRecord {
  id: string;
  studentId: string;
  fullName: string;
  category: StudentCategory | null;
  yearLevel: number | null;
  admissionYearStart: number | null;
  registrationStatus: RegistrationStatus | null;
  collegeId: string | null;
  deptId: string | null;
  hasJoinedDepartment: boolean;
  isDormResident: boolean;
  academicStatus: AcademicStatus;
  exitFlag: boolean;
  profileConfirmedAt: Date | null;
  profileOverrideFlag: boolean;
  portalStatusRaw: string | null;
  portalDepartmentRaw: string | null;
  portalBatchRaw: string | null;
  photoUrl: string | null;
  portalVerifiedAt: Date | null;
  verificationSource: StudentVerificationSource;
}

export interface StudentVerificationResult {
  matched: boolean;
  student?: StudentRecord;
  reason?: 'NOT_FOUND' | 'NAME_MISMATCH';
}

export interface UpsertStudentInput {
  studentId: string;
  fullName: string;
  category: StudentCategory;
  yearLevel: number;
  collegeId: string;
  deptId: string | null;
  hasJoinedDepartment: boolean;
  isDormResident: boolean;
  academicStatus: AcademicStatus;
  admissionYearStart?: number | null;
  registrationStatus?: RegistrationStatus | null;
}

/**
 * Abstraction over ASTU's student information system.
 * MVP reads/updates the local PostgreSQL mirror; future versions swap in the live EStudent REST API.
 */
export interface StudentSyncService {
  verifyStudentIdentity(studentId: string, fullName: string): Promise<StudentVerificationResult>;
  getStudentByUniversityId(studentId: string): Promise<StudentRecord | null>;
  getStudentById(id: string): Promise<StudentRecord | null>;
  updateStudentExitStatus(
    id: string,
    update: { academicStatus: AcademicStatus; exitFlag?: boolean },
    tx?: Prisma.TransactionClient,
  ): Promise<StudentRecord>;
  upsertStudentsBatch(
    rows: UpsertStudentInput[],
    tx?: Prisma.TransactionClient,
  ): Promise<{ created: number; updated: number }>;
}
