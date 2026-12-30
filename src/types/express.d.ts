import type { Role, VerificationStatus } from '@prisma/client';

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  isActive: boolean;
  verificationStatus: VerificationStatus;
  verificationDeadlineAt: Date | null;
  linkedStudentId: string | null;
  serviceUnitId: string | null;
  deptId: string | null;
  collegeId: string | null;
  entityId: string | null;
}

export interface ActiveSession {
  id: string;
  userId: string;
  expiresAt: Date;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
      session?: ActiveSession;
    }
  }
}

export {};
