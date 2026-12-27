export type PortalVerificationErrorCode =
  | 'STUDENT_NAME_NOT_FOUND'
  | 'STUDENT_ID_NOT_FOUND'
  | 'STUDENT_ID_MISMATCH'
  | 'AMBIGUOUS_MATCH'
  | 'PORTAL_UNAVAILABLE'
  | 'PORTAL_CHALLENGE_DETECTED'
  | 'PORTAL_LAYOUT_CHANGED'
  | 'PORTAL_VERIFICATION_DISABLED';

export interface PortalStudentRow {
  firstName: string;
  fatherName: string;
  grandfatherName: string;
  fullName: string;
  department: string;
  batch: string;
  status: string;
  photoUrl: string | null;
}

export interface VerifiedPortalStudent {
  officialFullName: string;
  firstName: string;
  fatherName: string;
  grandfatherName: string;
  officialStudentId: string;
  departmentRaw: string;
  batchRaw: string;
  statusRaw: string;
  photoUrl: string | null;
}

export type PortalVerificationResult =
  | {
      ok: true;
      step1Matched: true;
      step2Matched: true;
      student: VerifiedPortalStudent;
    }
  | {
      ok: false;
      step1Matched: boolean;
      step2Matched: boolean;
      errorCode: PortalVerificationErrorCode;
      errorMessage: string;
      retryable: boolean;
      tripCircuitBreaker: boolean;
      rawDebug?: Record<string, unknown>;
    };

export interface StudentPortalVerificationService {
  verifyStudent(input: {
    submittedFullName: string;
    submittedStudentId: string;
  }): Promise<PortalVerificationResult>;
}
