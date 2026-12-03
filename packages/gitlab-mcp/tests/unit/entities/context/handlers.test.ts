/**
 * Unit tests for context handlers
 *
 * Tests the handleManageContext dispatcher and individual handlers.
 */

import { handleManageContext } from '../../../../src/entities/context/handlers';
import { ContextManager } from '../../../../src/entities/context/context-manager';

jest.mock('../../../../src/profiles/loader', () => ({
  ProfileLoader: jest.fn().mockImplementation(() => ({
    listProfiles: jest.fn().mockResolvedValue([
      {
        name: 'readonly',
        description: 'Read-only preset',
        readOnly: true,
        isBuiltIn: true,
        isPreset: true,
      },
    ]),
    loadPreset: jest.fn().mockResolvedValue({
      description: 'Test preset',
      read_only: false,
    }),
  })),
}));

jest.mock('../../../../src/entities/context/accounts', () => ({
  handleListAccounts: jest.fn().mockResolvedValue(['listed']),
  handleLinkAccount: jest.fn().mockResolvedValue({ linked: true }),
  handleUnlinkAccount: jest.fn().mockResolvedValue({ unlinked: true }),
}));

describe('handleManageContext', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    ContextManager.resetInstance();
    jest.clearAllMocks();

    process.env = {
      ...originalEnv,
      GITLAB_API_URL: 'https://gitlab.example.com',
      GITLAB_READ_ONLY_MODE: 'false',
      OAUTH_ENABLED: 'false',
    };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  // Each account action reaches its own handler with the input it was called with.
  describe('account actions', () => {
    it('dispatches list, link and unlink to the account handlers', async () => {
      const accounts = jest.requireMock('../../../../src/entities/context/accounts');

      expect(await handleManageContext({ action: 'list_accounts' })).toEqual(['listed']);
      expect(
        await handleManageContext({ action: 'link_account', instance: 'https://gitlab.com' }),
      ).toEqual({ linked: true });
      expect(await handleManageContext({ action: 'unlink_account', account: 'b' })).toEqual({
        unlinked: true,
      });
      expect(accounts.handleLinkAccount).toHaveBeenCalledWith({
        action: 'link_account',
        instance: 'https://gitlab.com',
      });
      expect(accounts.handleUnlinkAccount).toHaveBeenCalledWith({
        action: 'unlink_account',
        account: 'b',
      });
    });
  });

  describe('action: show', () => {
    it('returns the effective context without a per-chat snapshot', async () => {
      const result = await handleManageContext({ action: 'show' });

      expect(result).toHaveProperty('host');
      expect(result).toHaveProperty('apiUrl');
      expect(result).toHaveProperty('readOnly');
      expect(result).toHaveProperty('oauthMode');
      expect(result).not.toHaveProperty('initialContext');
    });
  });

  describe('action: list_presets', () => {
    it('should return array of presets', async () => {
      const result = await handleManageContext({ action: 'list_presets' });

      expect(Array.isArray(result)).toBe(true);
    });
  });
});
