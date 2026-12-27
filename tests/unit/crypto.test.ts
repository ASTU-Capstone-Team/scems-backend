import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { generateCertificateCode, generateOpaqueToken, hashToken } from '../../src/utils/crypto.js';

describe('crypto utils', () => {
  it('generates opaque tokens whose SHA-256 hash matches deterministically', () => {
    const first = generateOpaqueToken();
    const second = generateOpaqueToken();

    assert.notEqual(first.rawToken, second.rawToken);
    assert.notEqual(first.tokenHash, second.tokenHash);
    assert.equal(hashToken(first.rawToken), first.tokenHash);
    assert.equal(first.tokenHash.length, 64);
  });

  it('generates formatted certificate verification codes', () => {
    const code = generateCertificateCode(2026);
    assert.match(code, /^ASTU-CLR-2026-[A-Z2-9]{8}$/);
  });
});
