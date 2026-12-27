import { normalizeFullName, normalizeStudentId } from './portalMapper.js';
import type {
  PortalVerificationResult,
  StudentPortalVerificationService,
  VerifiedPortalStudent,
} from './portalVerification.interface.js';

/**
 * Deterministic mock adapter used in automated tests & CI (no Chromium, no network).
 */
export class MockPortalVerificationService implements StudentPortalVerificationService {
  private readonly records = new Map<string, VerifiedPortalStudent>();

  constructor(seedRecords: VerifiedPortalStudent[] = []) {
    for (const record of seedRecords) {
      this.records.set(normalizeFullName(record.officialFullName), record);
    }
  }

  register(record: VerifiedPortalStudent): void {
    this.records.set(normalizeFullName(record.officialFullName), record);
  }

  async verifyStudent(input: {
    submittedFullName: string;
    submittedStudentId: string;
  }): Promise<PortalVerificationResult> {
    const record = this.records.get(normalizeFullName(input.submittedFullName));
    if (!record) {
      return {
        ok: false,
        step1Matched: false,
        step2Matched: false,
        errorCode: 'STUDENT_NAME_NOT_FOUND',
        errorMessage: 'No exact student record matched the full name you provided.',
        retryable: false,
        tripCircuitBreaker: false,
      };
    }

    if (
      normalizeStudentId(record.officialStudentId) !== normalizeStudentId(input.submittedStudentId)
    ) {
      return {
        ok: false,
        step1Matched: true,
        step2Matched: false,
        errorCode: 'STUDENT_ID_MISMATCH',
        errorMessage:
          'The Student ID you entered does not match the official ASTU portal record for this name.',
        retryable: false,
        tripCircuitBreaker: false,
      };
    }

    return {
      ok: true,
      step1Matched: true,
      step2Matched: true,
      student: record,
    };
  }
}

export class DisabledPortalVerificationService implements StudentPortalVerificationService {
  async verifyStudent(): Promise<PortalVerificationResult> {
    return {
      ok: false,
      step1Matched: false,
      step2Matched: false,
      errorCode: 'PORTAL_VERIFICATION_DISABLED',
      errorMessage: 'Automated portal verification is currently disabled.',
      retryable: false,
      tripCircuitBreaker: false,
    };
  }
}
