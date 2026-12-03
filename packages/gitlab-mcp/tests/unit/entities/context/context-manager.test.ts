/**
 * Unit tests for ContextManager
 *
 * manage_context shows the caller's effective configuration through the configuration
 * service: the operator configuration narrowed by the account's settings. A request carries
 * no chat identity, so every chat of an account sees the same context and another
 * account's never changes it.
 */

let mockGitLabBaseUrl = 'https://gitlab.example.com';
let mockGitLabReadOnlyMode = false;

jest.mock('../../../../src/config', () => ({
  get GITLAB_BASE_URL() {
    return mockGitLabBaseUrl;
  },
  get GITLAB_READ_ONLY_MODE() {
    return mockGitLabReadOnlyMode;
  },
}));

const mockPresets: Record<string, unknown> = {
  readonly: { description: 'Read-only preset', read_only: true },
  developer: { description: 'Developer preset', read_only: false },
  'multi-projects': { scope: { projects: ['team/project1', 'team/project2', 'team/project3'] } },
  'multi-groups': { scope: { groups: ['team-a', 'team-b'], includeSubgroups: true } },
  'namespace-scope': { scope: { namespace: 'my-namespace', includeSubgroups: true } },
  'single-project-scope': { scope: { projects: ['only-project'] } },
  'single-group-scope': { scope: { groups: ['only-group'] } },
  'empty-scope': { scope: { includeSubgroups: true } },
  'no-wiki': { features: { wiki: false } },
};

const mockLoadPreset = jest.fn((name: string) =>
  mockPresets[name]
    ? Promise.resolve(mockPresets[name])
    : Promise.reject(new Error(`Preset not found: ${name}`)),
);

jest.mock('../../../../src/profiles/loader', () => ({
  ProfileLoader: jest.fn().mockImplementation(() => ({
    listProfiles: jest.fn().mockResolvedValue([
      { name: 'readonly', readOnly: true, isBuiltIn: true, isPreset: true },
      { name: 'developer', readOnly: false, isBuiltIn: true, isPreset: true },
      {
        name: 'production',
        host: 'gitlab.example.com',
        readOnly: false,
        isBuiltIn: false,
        isPreset: false,
      },
    ]),
    loadPreset: (name: string) => mockLoadPreset(name),
  })),
}));

// A real configuration service over an in-memory store.
let mockService: unknown;
jest.mock('../../../../src/configuration', () => {
  const actual = jest.requireActual('../../../../src/configuration/caller');
  return {
    ...actual,
    getConfigurationService: () => mockService,
  };
});

import {
  ContextManager,
  getContextManager,
} from '../../../../src/entities/context/context-manager';
import { ConfigurationService } from '../../../../src/configuration/service';
import { runWithCaller, type Caller } from '../../../../src/configuration/caller';
import type { AccountSettingsRecord, AccountSettings } from '../../../../src/configuration/types';

function memoryStore() {
  const records = new Map<string, AccountSettingsRecord>();
  return {
    records,
    get: async (key: string) => records.get(key),
    put: async (key: string, settings: AccountSettings, expected: number) => {
      const version = records.get(key)?.version ?? 0;
      if (version !== expected) return undefined;
      const record = { accountKey: key, settings, version: version + 1, updatedAt: 1 };
      records.set(key, record);
      return record;
    },
  };
}

function caller(accountKey: string, sessionKey: string): Caller {
  return {
    accountKey,
    sessionKey,
    accountLabel: accountKey,
    instanceUrl: 'https://gitlab.example.com',
    oauth: false,
  };
}

const alice1 = caller('alice', 's1');
const alice2 = caller('alice', 's2');
const bob = caller('bob', 's3');

describe('ContextManager', () => {
  const originalEnv = process.env;
  let service: ConfigurationService;

  beforeEach(() => {
    ContextManager.resetInstance();
    jest.clearAllMocks();
    mockGitLabBaseUrl = 'https://gitlab.example.com';
    mockGitLabReadOnlyMode = false;
    process.env = { ...originalEnv, OAUTH_ENABLED: 'false' };
    const store = memoryStore();
    service = new ConfigurationService(
      async () => store,
      { load: (name) => mockLoadPreset(name) },
      async () => undefined,
    );
    mockService = service;
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  describe('singleton pattern', () => {
    it('returns the same instance until reset', () => {
      const first = ContextManager.getInstance();
      expect(ContextManager.getInstance()).toBe(first);
      expect(getContextManager()).toBe(first);
      ContextManager.resetInstance();
      expect(ContextManager.getInstance()).not.toBe(first);
    });
  });

  describe('getContext', () => {
    it('reports the operator configuration for a caller without settings', async () => {
      const context = await runWithCaller(alice1, () => getContextManager().getContext());

      expect(context).toEqual({
        host: 'gitlab.example.com',
        apiUrl: 'https://gitlab.example.com',
        readOnly: false,
        oauthMode: false,
        presetName: undefined,
        disabledToolGroups: [],
        scope: undefined,
      });
    });

    it('reports the operator read-only mode', async () => {
      mockGitLabReadOnlyMode = true;

      expect((await getContextManager().getContext()).readOnly).toBe(true);
    });

    it('reports OAuth mode', async () => {
      process.env.OAUTH_ENABLED = 'true';

      expect((await getContextManager().getContext()).oauthMode).toBe(true);
    });

    it('uses the server instance outside a tool call', async () => {
      mockGitLabBaseUrl = 'https://other.example.com';

      expect((await getContextManager().getContext()).host).toBe('other.example.com');
    });

    // A configured instance that is not a URL is shown as configured rather than failing.
    it('shows an instance that is not a URL as it is', async () => {
      const context = await runWithCaller({ ...alice1, instanceUrl: 'gitlab-internal' }, () =>
        getContextManager().getContext(),
      );

      expect(context.host).toBe('gitlab-internal');
    });

    // No chat state: every chat of the account sees its settings, another account does not.
    it('reports the account settings to every chat of the account and to no other account', async () => {
      await service.updateAccount(alice1, { preset: 'readonly' });

      const sameAccount = await runWithCaller(alice2, () => getContextManager().getContext());
      const otherAccount = await runWithCaller(bob, () => getContextManager().getContext());

      expect(sameAccount).toMatchObject({ presetName: 'readonly', readOnly: true });
      expect(otherAccount).toMatchObject({ presetName: undefined, readOnly: false });
    });

    // The settings panel shows these: groups the preset turned off count, not only the
    // account's own choices.
    it('reports the tool groups off, by the account and by its preset', async () => {
      await service.updateAccount(alice1, { preset: 'no-wiki', disabledToolGroups: ['mrs'] });

      const context = await runWithCaller(alice1, () => getContextManager().getContext());

      expect(context.disabledToolGroups).toEqual(['mrs', 'wiki']);
    });

    // The account's own scope is its choice; a preset's scope is not.
    it('marks a scope the account chose and not one its preset defines', async () => {
      await service.updateAccount(alice1, {
        preset: 'multi-groups',
        scope: { type: 'group', path: 'team', includeSubgroups: false },
      });
      await service.updateAccount(bob, { preset: 'multi-groups' });

      const chosen = await runWithCaller(alice1, () => getContextManager().getContext());
      const fromPreset = await runWithCaller(bob, () => getContextManager().getContext());

      expect(chosen.scope).toEqual({
        type: 'group',
        path: 'team',
        includeSubgroups: false,
        detected: true,
      });
      expect(fromPreset.scope).toMatchObject({ path: 'team-a', detected: false });
    });
  });

  describe('listPresets', () => {
    // Presets only: full profiles carry a host and credentials, which a chat cannot switch to.
    it('lists the presets', async () => {
      const presets = await getContextManager().listPresets();

      expect(presets.map((p) => p.name)).toEqual(['readonly', 'developer']);
    });
  });

  describe('scopes of presets', () => {
    it.each([
      [
        'multi-projects',
        {
          type: 'project',
          path: 'team/project1',
          additionalPaths: ['team/project2', 'team/project3'],
        },
      ],
      [
        'multi-groups',
        { type: 'group', path: 'team-a', additionalPaths: ['team-b'], includeSubgroups: true },
      ],
      ['namespace-scope', { type: 'group', path: 'my-namespace', includeSubgroups: true }],
      [
        'single-project-scope',
        { type: 'project', path: 'only-project', additionalPaths: undefined },
      ],
      ['single-group-scope', { type: 'group', path: 'only-group', additionalPaths: undefined }],
    ])('shows the scope of preset %s', async (preset, expected) => {
      await service.updateAccount(alice1, { preset });

      const context = await runWithCaller(alice1, () => getContextManager().getContext());

      expect(context.scope).toMatchObject({ ...expected, detected: false });
    });

    it('reports a preset scope without any target', async () => {
      await service.updateAccount(alice1, { preset: 'empty-scope' });

      await expect(runWithCaller(alice1, () => getContextManager().getContext())).rejects.toThrow(
        'Invalid scope configuration',
      );
    });
  });
});
