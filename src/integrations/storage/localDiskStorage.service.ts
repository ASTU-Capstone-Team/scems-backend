import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { access, mkdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { env } from '../../config/env.js';
import type { StorageAdapter, StoredObject } from './storage.interface.js';

export class LocalDiskStorageAdapter implements StorageAdapter {
  private readonly rootDir: string;

  constructor(rootDir: string = env.STORAGE_DIR) {
    this.rootDir = path.resolve(process.cwd(), rootDir);
  }

  private resolveSafePath(key: string): string {
    const normalized = path.normalize(key).replace(/^(\.\.(\/|\\|$))+/, '');
    const fullPath = path.resolve(this.rootDir, normalized);
    if (!fullPath.startsWith(this.rootDir + path.sep) && fullPath !== this.rootDir) {
      throw new Error('Invalid storage key: path traversal blocked');
    }
    return fullPath;
  }

  async putObject(input: {
    buffer: Buffer;
    extension: string;
    mimeType: string;
    prefix?: string;
  }): Promise<StoredObject> {
    const safePrefix = input.prefix ? input.prefix.replace(/[^a-zA-Z0-9_-]/g, '') : 'files';
    const safeExt = input.extension.startsWith('.') ? input.extension : `.${input.extension}`;
    const key = path.posix.join(safePrefix, `${randomUUID()}${safeExt.toLowerCase()}`);
    const fullPath = this.resolveSafePath(key);

    await mkdir(path.dirname(fullPath), { recursive: true });
    await writeFile(fullPath, input.buffer);

    return {
      key,
      sizeBytes: input.buffer.byteLength,
    };
  }

  getStream(key: string): Readable {
    const fullPath = this.resolveSafePath(key);
    return createReadStream(fullPath);
  }

  async exists(key: string): Promise<boolean> {
    try {
      await access(this.resolveSafePath(key));
      return true;
    } catch {
      return false;
    }
  }

  async deleteObject(key: string): Promise<void> {
    try {
      await unlink(this.resolveSafePath(key));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw err;
      }
    }
  }
}

export const storageAdapter = new LocalDiskStorageAdapter();
