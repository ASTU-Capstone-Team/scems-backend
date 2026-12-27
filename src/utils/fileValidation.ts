import path from 'node:path';

export type AllowedUploadKind = 'pdf' | 'jpeg' | 'png';

const EXTENSION_TO_KIND = new Map<string, AllowedUploadKind>([
  ['.pdf', 'pdf'],
  ['.jpg', 'jpeg'],
  ['.jpeg', 'jpeg'],
  ['.png', 'png'],
]);

const KIND_TO_MIME: Record<AllowedUploadKind, string> = {
  pdf: 'application/pdf',
  jpeg: 'image/jpeg',
  png: 'image/png',
};

const KIND_TO_EXT: Record<AllowedUploadKind, string> = {
  pdf: '.pdf',
  jpeg: '.jpg',
  png: '.png',
};

function detectKindByMagicBytes(buffer: Buffer): AllowedUploadKind | null {
  if (buffer.length >= 4) {
    // PDF: %PDF
    if (buffer[0] === 0x25 && buffer[1] === 0x50 && buffer[2] === 0x44 && buffer[3] === 0x46) {
      return 'pdf';
    }
    // JPEG: FF D8 FF
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
      return 'jpeg';
    }
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'png';
  }

  return null;
}

export interface FileValidationResult {
  valid: true;
  kind: AllowedUploadKind;
  mimeType: string;
  extension: string;
}

export interface FileValidationFailure {
  valid: false;
  reason: string;
}

/**
 * Validates uploaded files by size, extension, declared MIME, and magic bytes (BR-13).
 */
export function validateUploadedFile(input: {
  originalFilename: string;
  declaredMimeType: string;
  buffer: Buffer;
  maxBytes: number;
  allowedKinds?: AllowedUploadKind[];
}): FileValidationResult | FileValidationFailure {
  if (input.buffer.length === 0) {
    return { valid: false, reason: 'Uploaded file is empty' };
  }

  if (input.buffer.length > input.maxBytes) {
    return {
      valid: false,
      reason: `File exceeds maximum allowed size of ${Math.floor(input.maxBytes / (1024 * 1024))} MB`,
    };
  }

  const ext = path.extname(input.originalFilename).toLowerCase();
  const extKind = EXTENSION_TO_KIND.get(ext);
  if (!extKind) {
    return { valid: false, reason: 'Only .pdf, .jpg, .jpeg, and .png files are allowed' };
  }

  const magicKind = detectKindByMagicBytes(input.buffer);
  if (!magicKind) {
    return { valid: false, reason: 'File content does not match a valid PDF, JPEG, or PNG file' };
  }

  if (magicKind !== extKind) {
    return {
      valid: false,
      reason: 'File extension does not match the actual file content',
    };
  }

  const expectedMime = KIND_TO_MIME[magicKind];
  if (input.declaredMimeType.toLowerCase() !== expectedMime) {
    return {
      valid: false,
      reason: `Invalid MIME type; expected ${expectedMime}`,
    };
  }

  const allowed = input.allowedKinds ?? ['pdf', 'jpeg', 'png'];
  if (!allowed.includes(magicKind)) {
    return {
      valid: false,
      reason: `This upload accepts only: ${allowed.join(', ')}`,
    };
  }

  return {
    valid: true,
    kind: magicKind,
    mimeType: expectedMime,
    extension: KIND_TO_EXT[magicKind],
  };
}
