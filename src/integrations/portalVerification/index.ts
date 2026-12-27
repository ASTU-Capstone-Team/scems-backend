import { env } from '../../config/env.js';
import { AstuPortalVerificationService } from './astuPortalVerification.service.js';
import {
  DisabledPortalVerificationService,
  MockPortalVerificationService,
} from './mockPortalVerification.service.js';
import type { StudentPortalVerificationService } from './portalVerification.interface.js';

export function createPortalVerificationService(): StudentPortalVerificationService {
  if (env.PORTAL_VERIFICATION_MODE === 'mock') {
    return new MockPortalVerificationService();
  }
  if (env.PORTAL_VERIFICATION_MODE === 'disabled') {
    return new DisabledPortalVerificationService();
  }
  return new AstuPortalVerificationService();
}

export const portalVerificationService: StudentPortalVerificationService =
  createPortalVerificationService();
