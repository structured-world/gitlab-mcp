/**
 * A call naming no account runs as the request's own account, unless its target belongs to
 * the working scope of exactly one other account of the same authorization. Any doubt (no
 * target, several or no matching accounts, a single account) keeps the request's own.
 */

jest.mock('../../../src/accounts/chat-accounts', () => {
  const actual = jest.requireActual('../../../src/accounts/chat-accounts');
  return { ...actual, routableAccounts: jest.fn() };
});

const mockSettings = new Map<string, unknown>();
jest.mock('../../../src/configuration', () => {
  const { ConfigurationService } = jest.requireActual('../../../src/configuration/service');
  const service = new ConfigurationService(
    async () => ({
      get: async (key: string) =>
        mockSettings.has(key)
          ? { accountKey: key, settings: mockSettings.get(key), version: 1, updatedAt: 1 }
          : undefined,
      put: async () => undefined,
    }),
    { load: async () => ({}) },
    async () => undefined,
  );
  return { getConfigurationService: () => service };
});

import { routedAccount } from '../../../src/accounts/account-routing';
import {
  AccountUnavailableError,
  routableAccounts,
  type RoutableAccount,
} from '../../../src/accounts/chat-accounts';

const mockAccounts = routableAccounts as jest.MockedFunction<typeof routableAccounts>;

function account(id: string, primary: boolean): RoutableAccount {
  return { id, label: id, instanceUrl: 'https://gitlab.example.com', primary, settingsKey: id };
}

function scoped(key: string, path: string, type: 'project' | 'group' = 'group'): void {
  mockSettings.set(key, { scope: { type, path, includeSubgroups: true } });
}

const own = account('own', true);
const work = account('work', false);
const hobby = account('hobby', false);

describe('routedAccount', () => {
  beforeEach(() => {
    mockSettings.clear();
    mockAccounts.mockReset();
    mockAccounts.mockResolvedValue([own, work, hobby]);
  });

  it('routes a call to the only other account whose scope contains its project', async () => {
    scoped('work', 'company');
    scoped('hobby', 'me');

    await expect(routedAccount({ action: 'list', project_id: 'company/app' })).resolves.toBe(
      'work',
    );
  });

  // The request's own account wins a tie it is part of: routing never takes a call away from
  // the account the connection signed in with when that one fits as well.
  it("keeps the request's own account when its scope contains the target too", async () => {
    scoped('own', 'company');
    scoped('work', 'company');

    await expect(
      routedAccount({ action: 'list', project_id: 'company/app' }),
    ).resolves.toBeUndefined();
  });

  it('keeps the own account when several other accounts contain the target', async () => {
    scoped('work', 'company');
    scoped('hobby', 'company');

    await expect(
      routedAccount({ action: 'list', project_id: 'company/app' }),
    ).resolves.toBeUndefined();
  });

  it('keeps the own account when no account contains the target', async () => {
    scoped('work', 'company');

    await expect(
      routedAccount({ action: 'list', project_id: 'other/app' }),
    ).resolves.toBeUndefined();
  });

  // An account without a scope works everywhere, so it is no evidence the target is its.
  it('does not route by an account without a working scope', async () => {
    await expect(
      routedAccount({ action: 'list', project_id: 'company/app' }),
    ).resolves.toBeUndefined();
  });

  // Nothing to route by: the accounts are not even listed.
  it('keeps the own account for a call naming no project or group', async () => {
    scoped('work', 'company');

    await expect(routedAccount({ action: 'list' })).resolves.toBeUndefined();
    expect(mockAccounts).not.toHaveBeenCalled();
  });

  // A numeric id is a path only after a lookup, on some account: no evidence to route by.
  it('keeps the own account for a numeric target', async () => {
    scoped('work', 'company');

    await expect(routedAccount({ action: 'list', project_id: 42 })).resolves.toBeUndefined();
    expect(mockAccounts).not.toHaveBeenCalled();
  });

  it('keeps the own account when the authorization has a single account', async () => {
    mockAccounts.mockResolvedValue([own]);
    scoped('own', 'company');

    await expect(
      routedAccount({ action: 'list', project_id: 'company/app' }),
    ).resolves.toBeUndefined();
  });

  // `namespace` names a project or a group, as the scope check reads it: a group scope
  // without subgroups contains the group itself.
  it('routes a namespace that is the group of an account scope', async () => {
    mockSettings.set('work', {
      scope: { type: 'group', path: 'company', includeSubgroups: false },
    });

    await expect(routedAccount({ action: 'list', namespace: 'company' })).resolves.toBe('work');
  });

  it('routes a group target too', async () => {
    scoped('hobby', 'me');

    await expect(routedAccount({ action: 'list', group_id: 'me/side' })).resolves.toBe('hobby');
  });

  // A request that is not signed in has only its own account; the call reports that itself.
  it('keeps the own account when the request is not signed in', async () => {
    mockAccounts.mockRejectedValue(new AccountUnavailableError('not signed in'));

    await expect(
      routedAccount({ action: 'list', project_id: 'company/app' }),
    ).resolves.toBeUndefined();
  });

  it('surfaces a failure to list the accounts that is not an unusable account', async () => {
    mockAccounts.mockRejectedValue(new Error('database down'));

    await expect(routedAccount({ action: 'list', project_id: 'company/app' })).rejects.toThrow(
      'database down',
    );
  });
});
