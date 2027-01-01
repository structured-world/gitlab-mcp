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

import { createStorageBackend } from '../../../../src/oauth/storage/factory';
import { logInfo } from '../../../../src/logger';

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

  // The path is optional: without it the documented default applies.
  it.each([
    ['/data/sessions.json', '/data/sessions.json'],
    [undefined, './data/oauth-sessions.json'],
  ])('keeps sessions in a file for OAUTH_STORAGE_FILE_PATH=%s', (configured, filePath) => {
    process.env.OAUTH_STORAGE_TYPE = 'file';
    if (configured !== undefined) process.env.OAUTH_STORAGE_FILE_PATH = configured;

    expect(createStorageBackend().type).toBe('file');
    expect(logInfo).toHaveBeenLastCalledWith(
      'Using file-based session storage',
      expect.objectContaining({ filePath }),
    );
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
