import { AppError } from '../../middleware/errorHandler.js';

/** BR-08: dormitory assets are replaced physically, never settled in cash. */
export function assertHoldAmountAllowed(
  isDormitory: boolean,
  amountEtb: number | null | undefined,
): void {
  if (isDormitory && amountEtb !== null && amountEtb !== undefined) {
    throw new AppError(
      400,
      'DORM_CASH_NOT_ALLOWED',
      'Dormitory holds are settled by replacing the item, not with cash. Remove the amount.',
    );
  }
}
