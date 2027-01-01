/**
 * Storage backend selection: OAUTH_STORAGE_TYPE picks memory or file, and any other value is
 * refused instead of silently keeping sessions in memory.
 */

jest.mock('../../../../src/logger', () => ({
  logInfo: jest.fn(),
  logDebug: jest.fn(),
  logWarn: jest.fn(),
  logError: jest.fn(),
}));

import {
  createStorageBackend,
  getStorageType,
  validateStorageConfig,
} from '../../../../src/oauth/storage/factory';

const savedEnv = { ...process.env };

beforeEach(() => {
  delete process.env.OAUTH_STORAGE_TYPE;
  delete process.env.OAUTH_STORAGE_FILE_PATH;
});

afterEach(() => {
  process.env = { ...savedEnv };
});

const UNSUPPORTED =
  'OAUTH_STORAGE_TYPE "postgresql" is not supported. Use "file" to keep sessions across restarts, or "memory"';

describe('createStorageBackend', () => {
  it.each([undefined, '', 'memory', 'MEMORY'])(
    'keeps sessions in memory for OAUTH_STORAGE_TYPE=%s',
    (type) => {
      if (type !== undefined) process.env.OAUTH_STORAGE_TYPE = type;

      expect(createStorageBackend().type).toBe('memory');
    },
  );

  it('uses the file backend when configured', () => {
    Object.assign(process.env, {
      OAUTH_STORAGE_TYPE: 'file',
      OAUTH_STORAGE_FILE_PATH: '/tmp/sessions.json',
    });

    expect(createStorageBackend().type).toBe('file');
  });

  it('prefers the explicit configuration over the environment', () => {
    process.env.OAUTH_STORAGE_TYPE = 'file';

    expect(createStorageBackend({ type: 'memory' }).type).toBe('memory');
  });

  // A server configured for the removed PostgreSQL storage must not start on memory: every
  // restart would sign all users out with nothing pointing at the configuration.
  it('refuses an unsupported storage type', () => {
    process.env.OAUTH_STORAGE_TYPE = 'postgresql';

    expect(() => createStorageBackend()).toThrow(UNSUPPORTED);
  });
});

describe('validateStorageConfig', () => {
  it('reports an unsupported storage type', () => {
    process.env.OAUTH_STORAGE_TYPE = 'postgresql';

    expect(validateStorageConfig()).toEqual([UNSUPPORTED]);
  });

  it("rejects a file path that climbs with '..'", () => {
    Object.assign(process.env, {
      OAUTH_STORAGE_TYPE: 'file',
      OAUTH_STORAGE_FILE_PATH: '../sessions.json',
    });

    expect(validateStorageConfig()).toEqual(["File storage path must not contain '..'"]);
  });

  it('accepts a complete configuration', () => {
    Object.assign(process.env, {
      OAUTH_STORAGE_TYPE: 'file',
      OAUTH_STORAGE_FILE_PATH: '/data/sessions.json',
    });

    expect(validateStorageConfig()).toEqual([]);
    expect(getStorageType()).toBe('file');
  });
});
