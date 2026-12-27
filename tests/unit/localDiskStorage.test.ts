import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { LocalDiskStorageAdapter } from '../../src/integrations/storage/localDiskStorage.service.js';

describe('LocalDiskStorageAdapter', () => {
  it('stores, checks existence, streams, and deletes objects using UUID keys', async () => {
    const tmpRoot = await mkdtemp(path.join(os.tmpdir(), 'scems-storage-'));
    try {
      const adapter = new LocalDiskStorageAdapter(tmpRoot);
      const content = Buffer.from('test-certificate-bytes');

      const saved = await adapter.putObject({
        buffer: content,
        extension: '.pdf',
        mimeType: 'application/pdf',
        prefix: 'certificates',
      });

      assert.match(saved.key, /^certificates\/[0-9a-f-]{36}\.pdf$/);
      assert.equal(saved.sizeBytes, content.byteLength);
      assert.equal(await adapter.exists(saved.key), true);

      const chunks: Buffer[] = [];
      for await (const chunk of adapter.getStream(saved.key)) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      }
      assert.deepEqual(Buffer.concat(chunks), content);

      await adapter.deleteObject(saved.key);
      assert.equal(await adapter.exists(saved.key), false);
    } finally {
      await rm(tmpRoot, { recursive: true, force: true });
    }
  });
});
