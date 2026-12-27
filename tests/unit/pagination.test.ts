import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildPaginationMeta, resolvePagination } from '../../src/utils/pagination.js';

describe('pagination utils', () => {
  it('computes safe skip/take and clamps pageSize', () => {
    const normal = resolvePagination(2, 25);
    assert.deepEqual(normal, { page: 2, pageSize: 25, skip: 25, take: 25 });

    const clamped = resolvePagination(0, 500);
    assert.deepEqual(clamped, { page: 1, pageSize: 100, skip: 0, take: 100 });
  });

  it('builds pagination meta with at least 1 totalPage', () => {
    assert.deepEqual(buildPaginationMeta(1, 20, 0), {
      page: 1,
      pageSize: 20,
      total: 0,
      totalPages: 1,
    });
    assert.deepEqual(buildPaginationMeta(2, 20, 45), {
      page: 2,
      pageSize: 20,
      total: 45,
      totalPages: 3,
    });
  });
});
