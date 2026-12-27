import type { Readable } from 'node:stream';

export interface StoredObject {
  key: string;
  sizeBytes: number;
}

/**
 * Abstraction for private file storage (prerequisite uploads & generated PDF certificates).
 * MVP uses local disk outside web root; future versions swap in S3 / MinIO / R2.
 */
export interface StorageAdapter {
  putObject(input: {
    buffer: Buffer;
    extension: string;
    mimeType: string;
    prefix?: string;
  }): Promise<StoredObject>;
  getStream(key: string): Readable;
  exists(key: string): Promise<boolean>;
  deleteObject(key: string): Promise<void>;
}
