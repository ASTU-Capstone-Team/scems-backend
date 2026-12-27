import { createHash, randomBytes } from 'node:crypto';

/**
 * Generates a cryptographically random URL-safe token and its SHA-256 hash.
 * Only `tokenHash` should ever be stored in PostgreSQL.
 */
export function generateOpaqueToken(byteLength = 32): { rawToken: string; tokenHash: string } {
  const rawToken = randomBytes(byteLength).toString('base64url');
  return { rawToken, tokenHash: hashToken(rawToken) };
}

export function hashToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

/**
 * Generates a unique, human-readable, unguessable certificate verification code
 * (e.g., ASTU-CLR-2026-9F4K2M7Q).
 */
export function generateCertificateCode(year = new Date().getUTCFullYear()): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(8);
  let suffix = '';
  for (const byte of bytes) {
    suffix += alphabet[byte % alphabet.length];
  }
  return `ASTU-CLR-${year}-${suffix}`;
}
