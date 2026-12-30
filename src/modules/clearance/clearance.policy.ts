import type { AcademicStatus, ClearanceType, StageType } from '@prisma/client';
import { computeAcademicYearStart } from '../../integrations/portalVerification/portalMapper.js';
import { AppError } from '../../middleware/errorHandler.js';

// SRS §6.1 "Eligible Student Statuses" (BR-01)
export const ELIGIBLE_STATUSES: Readonly<Record<ClearanceType, readonly AcademicStatus[]>> = {
  GRADUATION: ['GRADUATING'],
  WITHDRAWAL: ['ACTIVE', 'DISMISSED'],
  ANNUAL: ['ACTIVE'],
  LOST_ID: ['ACTIVE', 'DISMISSED'],
};

const INELIGIBLE_MESSAGES: Readonly<Record<ClearanceType, string>> = {
  GRADUATION: 'Graduation clearance is only open to students with a GRADUATING academic status.',
  WITHDRAWAL: 'Withdrawal clearance requires an ACTIVE or DISMISSED academic status.',
  ANNUAL: 'End-of-year clearance requires an ACTIVE academic status.',
  LOST_ID: 'Lost ID clearance requires an ACTIVE or DISMISSED academic status.',
};

export function assertEligible(clearanceType: ClearanceType, status: AcademicStatus): void {
  if (!ELIGIBLE_STATUSES[clearanceType].includes(status)) {
    throw new AppError(
      409,
      'CLEARANCE_NOT_ELIGIBLE',
      `${INELIGIBLE_MESSAGES[clearanceType]} Contact the Office of the Registrar if your record is wrong.`,
    );
  }
}

/** Terms a student may file under: both semesters of the current and previous academic year. */
export function allowedAcademicTerms(now: Date, advanceMonth: number): string[] {
  const current = computeAcademicYearStart(now, advanceMonth);
  return [current, current - 1].flatMap((year) => [
    `${year}-${year + 1}-S1`,
    `${year}-${year + 1}-S2`,
  ]);
}

export function assertAcademicTerm(term: string, now: Date, advanceMonth: number): void {
  if (!allowedAcademicTerms(now, advanceMonth).includes(term)) {
    throw new AppError(
      400,
      'INVALID_ACADEMIC_TERM',
      'Select a semester from the current or previous academic year.',
    );
  }
}

export interface RoutedUnit {
  id: string;
  isDormitory: boolean;
  displayOrder: number;
}

export interface StageOneStep {
  serviceUnitId: string;
  stageType: Extract<StageType, 'SERVICE' | 'DORMITORY'>;
  stageOrder: 1;
  status: 'PENDING';
}

/**
 * BR-06: turns the units required by the routing rules into parallel Stage 1 steps.
 * An empty list is refused because a request without steps could never progress.
 */
export function buildStageOneSteps(units: readonly RoutedUnit[]): StageOneStep[] {
  if (units.length === 0) {
    throw new AppError(
      409,
      'ROUTING_NOT_CONFIGURED',
      'No clearance units are configured for your category and residency. Contact the System Administrator.',
    );
  }

  return [...units]
    .sort((a, b) => a.displayOrder - b.displayOrder)
    .map((unit) => ({
      serviceUnitId: unit.id,
      stageType: unit.isDormitory ? ('DORMITORY' as const) : ('SERVICE' as const),
      stageOrder: 1 as const,
      status: 'PENDING' as const,
    }));
}
