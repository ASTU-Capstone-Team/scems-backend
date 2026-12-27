import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { validateUploadedFile } from '../../src/utils/fileValidation.js';

const MAX_BYTES = 10 * 1024 * 1024;
const PDF_HEADER = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);
const PNG_HEADER = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
const JPG_HEADER = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);

describe('validateUploadedFile (BR-13)', () => {
  it('accepts genuine PDF, PNG, and JPEG uploads', () => {
    const pdf = validateUploadedFile({
      originalFilename: 'receipt.pdf',
      declaredMimeType: 'application/pdf',
      buffer: PDF_HEADER,
      maxBytes: MAX_BYTES,
    });
    assert.equal(pdf.valid, true);

    const png = validateUploadedFile({
      originalFilename: 'photo.png',
      declaredMimeType: 'image/png',
      buffer: PNG_HEADER,
      maxBytes: MAX_BYTES,
    });
    assert.equal(png.valid, true);

    const jpg = validateUploadedFile({
      originalFilename: 'id.jpg',
      declaredMimeType: 'image/jpeg',
      buffer: JPG_HEADER,
      maxBytes: MAX_BYTES,
    });
    assert.equal(jpg.valid, true);
  });

  it('rejects spoofed extension with mismatched magic bytes', () => {
    const spoofed = validateUploadedFile({
      originalFilename: 'malware.pdf',
      declaredMimeType: 'application/pdf',
      buffer: Buffer.from('MZ\x90\x00not-a-pdf'),
      maxBytes: MAX_BYTES,
    });
    assert.equal(spoofed.valid, false);
  });

  it('rejects PNG bytes disguised with .pdf extension', () => {
    const mismatch = validateUploadedFile({
      originalFilename: 'fake.pdf',
      declaredMimeType: 'application/pdf',
      buffer: PNG_HEADER,
      maxBytes: MAX_BYTES,
    });
    assert.equal(mismatch.valid, false);
  });

  it('rejects files exceeding maxBytes or disallowed kinds', () => {
    const oversized = validateUploadedFile({
      originalFilename: 'big.pdf',
      declaredMimeType: 'application/pdf',
      buffer: PDF_HEADER,
      maxBytes: 4,
    });
    assert.equal(oversized.valid, false);

    const wrongKind = validateUploadedFile({
      originalFilename: 'doc.pdf',
      declaredMimeType: 'application/pdf',
      buffer: PDF_HEADER,
      maxBytes: MAX_BYTES,
      allowedKinds: ['jpeg', 'png'],
    });
    assert.equal(wrongKind.valid, false);
  });
});
