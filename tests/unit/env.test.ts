import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseEnv } from '../../src/config/env.parser.js';

const baseEnv: NodeJS.ProcessEnv = {
  NODE_ENV: 'test',
  PORT: '5000',
  DATABASE_URL: 'postgresql://user:pass@localhost:5432/scems_test',
  DIRECT_URL: 'postgresql://user:pass@localhost:5432/scems_test',
  BETTER_AUTH_SECRET: 'a-very-long-test-secret-with-at-least-32-characters',
  BETTER_AUTH_URL: 'http://localhost:5000',
  CORS_ORIGINS: 'http://localhost:3000, https://app.example.edu',
};

describe('parseEnv', () => {
  it('parses valid config and derives defaults safely', () => {
    const parsed = parseEnv(baseEnv);

    assert.equal(parsed.PORT, 5000);
    assert.equal(parsed.isTest, true);
    assert.equal(parsed.isProduction, false);
    assert.deepEqual(parsed.CORS_ORIGINS, ['http://localhost:3000', 'https://app.example.edu']);
    assert.equal(parsed.FRONTEND_URL, 'http://localhost:3000');
    assert.equal(parsed.ENABLE_API_DOCS, true);
    assert.equal(parsed.COOKIE_SAME_SITE, 'lax');
    assert.equal(parsed.STORAGE_DIR, './storage');
    assert.equal(parsed.MAX_UPLOAD_BYTES, 10 * 1024 * 1024);
  });

  it('rejects missing or short BETTER_AUTH_SECRET without echoing secret value', () => {
    const shortSecret = 'super-sensitive-short-secret';
    assert.throws(
      () => parseEnv({ ...baseEnv, BETTER_AUTH_SECRET: shortSecret }),
      (err: Error) => {
        assert.match(err.message, /BETTER_AUTH_SECRET/);
        assert.doesNotMatch(err.message, new RegExp(shortSecret));
        return true;
      },
    );
  });

  it('requires sslmode=require for Neon/PostgreSQL URLs in production', () => {
    assert.throws(
      () =>
        parseEnv({
          ...baseEnv,
          NODE_ENV: 'production',
          DATABASE_URL: 'postgresql://user:secret@ep-pooler.us-east-2.aws.neon.tech/scems',
          DIRECT_URL:
            'postgresql://user:secret@ep-direct.us-east-2.aws.neon.tech/scems?sslmode=require',
        }),
      (err: Error) => {
        assert.match(err.message, /DATABASE_URL.*sslmode=require/);
        assert.doesNotMatch(err.message, /secret/);
        return true;
      },
    );

    const prod = parseEnv({
      ...baseEnv,
      NODE_ENV: 'production',
      DATABASE_URL:
        'postgresql://user:secret@ep-pooler.us-east-2.aws.neon.tech/scems?sslmode=require',
      DIRECT_URL:
        'postgresql://user:secret@ep-direct.us-east-2.aws.neon.tech/scems?sslmode=require',
    });
    assert.equal(prod.isProduction, true);
    assert.equal(prod.ENABLE_API_DOCS, false);
  });

  it('requires Google OAuth credentials to be provided as a pair', () => {
    assert.throws(
      () => parseEnv({ ...baseEnv, GOOGLE_CLIENT_ID: 'only-id-set' }),
      /GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must both be set or both omitted/,
    );
  });

  it('rejects non-postgres URLs', () => {
    assert.throws(
      () => parseEnv({ ...baseEnv, DATABASE_URL: 'mysql://user:pass@localhost:3306/db' }),
      /DATABASE_URL.*PostgreSQL/,
    );
  });
});
