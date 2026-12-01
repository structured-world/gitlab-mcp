/**
 * GitLab accounts of a connection: they are listed, and a call naming one works with it;
 * a call naming none works with the request's own. An account that cannot be used refuses
 * the call instead of falling back to another account.
 */

let mockOAuth = true;
jest.mock('../../../src/oauth/config', () => ({
  isOAuthEnabled: () => mockOAuth,
  loadOAuthConfig: () => (mockOAuth ? { issuer: 'https://mcp.example.com' } : null),
}));

jest.mock('../../../src/config', () => ({
  GITLAB_BASE_URL: 'https://git.corp.example.com',
  GITLAB_TOKEN: 'corp-token',
}));

jest.mock('../../../src/config/instances-loader', () => ({
  loadInstancesConfig: jest.fn().mockResolvedValue({
    instances: [
      { url: 'https://git.corp.example.com', label: 'Corporate GitLab', insecureSkipVerify: false },
      {
        url: 'https://gitlab.com',
        label: 'GitLab.com',
        tokenEnv: 'COM_TOKEN',
        insecureSkipVerify: false,
      },
      { url: 'https://gl.unset.example.com', tokenEnv: 'UNSET_TOKEN', insecureSkipVerify: false },
    ],
    source: 'file',
    sourceDetails: 'test',
  }),
}));

jest.mock('../../../src/oauth/session-store', () => {
  const { SessionStore } = jest.requireActual('../../../src/oauth/session-store');
  const { MemoryStorageBackend } = jest.requireActual('../../../src/oauth/storage/memory');
  return { sessionStore: new SessionStore(new MemoryStorageBackend({ silent: true })) };
});

jest.mock('../../../src/oauth/gitlab-token-refresh', () => {
  const actual = jest.requireActual('../../../src/oauth/gitlab-token-refresh');
  return { ...actual, withFreshGitLabToken: jest.fn(async (session: unknown) => session) };
});

jest.mock('../../../src/oauth/grant-revocation', () => ({
  liveGitLabAccessToken: jest.fn(
    async (session: { gitlabAccessToken: string }) => session.gitlabAccessToken,
  ),
  revokeGitLabGrant: jest.fn(),
}));

import {
  configuredInstanceFor,
  configuredInstanceToken,
} from '../../../src/accounts/instance-tokens';
import {
  AccountUnavailableError,
  listChatAccounts,
  routableAccounts,
  unlinkChatAccount,
  withAccount,
} from '../../../src/accounts/chat-accounts';
import { currentTokenAccount } from '../../../src/accounts/token-account';
import { sessionStore } from '../../../src/oauth/session-store';
import { getTokenContext, runWithTokenContext } from '../../../src/oauth/token-context';
import {
  GitLabGrantRevokedError,
  withFreshGitLabToken,
} from '../../../src/oauth/gitlab-token-refresh';
import { liveGitLabAccessToken, revokeGitLabGrant } from '../../../src/oauth/grant-revocation';
import { InstanceRegistry } from '../../../src/services/InstanceRegistry';
import { accountProfileId } from '../../../src/entities/context/profile';
import { resolveCaller } from '../../../src/configuration/caller';
import type { OAuthSession, TokenContext } from '../../../src/oauth/types';

const mockFresh = withFreshGitLabToken as jest.MockedFunction<typeof withFreshGitLabToken>;
const mockRevoke = revokeGitLabGrant as jest.MockedFunction<typeof revokeGitLabGrant>;
const mockLiveToken = liveGitLabAccessToken as jest.MockedFunction<typeof liveGitLabAccessToken>;

function session(overrides: Partial<OAuthSession>): OAuthSession {
  return {
    id: 'primary',
    mcpAccessToken: 'mcp-access',
    mcpRefreshToken: 'mcp-refresh',
    mcpTokenExpiry: Date.now() + 3600_000,
    gitlabAccessToken: 'corp-gitlab',
    gitlabRefreshToken: 'corp-refresh',
    gitlabTokenExpiry: Date.now() + 3600_000,
    gitlabUserId: 7,
    gitlabUsername: 'alice',
    gitlabApiUrl: 'https://git.corp.example.com',
    instanceLabel: 'Corporate GitLab',
    clientId: 'client',
    scopes: ['mcp:tools'],
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

const primary = session({});
const personal = session({
  id: 'linked-com',
  mcpAccessToken: '',
  mcpRefreshToken: '',
  gitlabAccessToken: 'com-gitlab',
  gitlabUserId: 99,
  gitlabUsername: 'alice-personal',
  gitlabApiUrl: 'https://gitlab.com',
  instanceLabel: 'GitLab.com',
  linkedToSessionId: 'primary',
  createdAt: 2000,
});
const personalId = accountProfileId('https://gitlab.com', 99);
const primaryId = accountProfileId('https://git.corp.example.com', 7);

const signedIn: TokenContext = {
  gitlabToken: 'corp-gitlab',
  gitlabUserId: 7,
  gitlabUsername: 'alice',
  sessionId: 'primary',
  apiUrl: 'https://git.corp.example.com',
  instanceLabel: 'Corporate GitLab',
};

function asSignedIn<T>(fn: () => Promise<T>): Promise<T> {
  return runWithTokenContext(signedIn, fn) as Promise<T>;
}

describe('accounts with OAuth', () => {
  beforeEach(async () => {
    mockOAuth = true;
    sessionStore.clear();
    jest.clearAllMocks();
    // Copies: the memory backend keeps the stored object, and a test that updates it must
    // not change the fixture of the next one.
    await sessionStore.createSession({ ...primary });
    await sessionStore.createSession({ ...personal });
  });

  it('lists the signed-in account first and the linked ones after it', async () => {
    const accounts = await asSignedIn(() => listChatAccounts());

    expect(accounts).toEqual([
      {
        id: primaryId,
        label: 'alice @ Corporate GitLab',
        instanceUrl: 'https://git.corp.example.com',
        username: 'alice',
        primary: true,
      },
      {
        id: personalId,
        label: 'alice-personal @ GitLab.com',
        instanceUrl: 'https://gitlab.com',
        username: 'alice-personal',
        primary: false,
      },
    ]);
  });

  // Routing reads each account's settings: its key must be the one the account's own
  // requests resolve to, or a linked account's scope would never be found.
  it('keys each account by the settings key its own requests use', async () => {
    const accounts = await asSignedIn(() => routableAccounts());
    const ownKey = asSignedIn(async () => resolveCaller(undefined, '').accountKey);
    const linkedKey = runWithTokenContext(
      { ...signedIn, gitlabUserId: 99, apiUrl: 'https://gitlab.com' },
      async () => resolveCaller(undefined, '').accountKey,
    );

    expect(accounts.map((account) => account.settingsKey)).toEqual([await ownKey, await linkedKey]);
  });

  // The stored instance of a session is optional (a nullable column): an account stored
  // without one belongs to the server's instance; one without a label is named by its host,
  // or by its stored address when that is not a URL.
  it('lists accounts stored without an instance or a label', async () => {
    await sessionStore.createSession(
      session({
        id: 'linked-no-instance',
        mcpAccessToken: '',
        mcpRefreshToken: '',
        gitlabUserId: 41,
        gitlabUsername: 'bob',
        gitlabApiUrl: undefined,
        instanceLabel: undefined,
        linkedToSessionId: 'primary',
        createdAt: 3000,
      }),
    );
    await sessionStore.createSession(
      session({
        id: 'linked-odd',
        mcpAccessToken: '',
        mcpRefreshToken: '',
        gitlabUserId: 42,
        gitlabUsername: 'carol',
        gitlabApiUrl: 'not-a-url',
        instanceLabel: undefined,
        linkedToSessionId: 'primary',
        createdAt: 4000,
      }),
    );

    const accounts = await asSignedIn(() => listChatAccounts());

    expect(accounts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          label: 'bob @ git.corp.example.com',
          instanceUrl: 'https://git.corp.example.com',
        }),
        expect.objectContaining({ label: 'carol @ not-a-url' }),
      ]),
    );
  });

  it('runs a call naming a linked account as that account, with its token and instance', async () => {
    const named = await asSignedIn(() => withAccount(personalId, async () => getTokenContext()));
    const unnamed = await asSignedIn(() => withAccount(undefined, async () => getTokenContext()));

    expect(named).toMatchObject({
      gitlabToken: 'com-gitlab',
      gitlabUserId: 99,
      gitlabUsername: 'alice-personal',
      apiUrl: 'https://gitlab.com',
      // The MCP session stays the one the connection signed in with.
      sessionId: 'primary',
    });
    expect(unnamed).toMatchObject({
      gitlabToken: 'corp-gitlab',
      apiUrl: 'https://git.corp.example.com',
    });
  });

  // Naming the request's own account needs no other token and no refresh.
  it('runs a call naming the signed-in account as that account', async () => {
    const context = await asSignedIn(() => withAccount(primaryId, async () => getTokenContext()));

    expect(context).toMatchObject({ gitlabToken: 'corp-gitlab', gitlabUserId: 7 });
    expect(mockFresh).not.toHaveBeenCalled();
  });

  // No silent fallback: a call naming an account never acts as another one.
  it('refuses a call naming an account that is no longer linked', async () => {
    await sessionStore.deleteSession('linked-com');
    const fn = jest.fn(async () => 'ran');

    await expect(asSignedIn(() => withAccount(personalId, fn))).rejects.toThrow(
      AccountUnavailableError,
    );
    expect(fn).not.toHaveBeenCalled();
  });

  it('refuses a call naming an account the connection does not have', async () => {
    await expect(
      asSignedIn(() => withAccount('gitlab:unknown', async () => 'ran')),
    ).rejects.toThrow('No account "gitlab:unknown"');
  });

  it('asks to link again when GitLab refuses the named account', async () => {
    mockFresh.mockRejectedValueOnce(new GitLabGrantRevokedError('invalid_grant'));

    await expect(asSignedIn(() => withAccount(personalId, async () => 'ran'))).rejects.toThrow(
      'link the account again',
    );
  });

  it('refuses a call with a retry hint when the refresh fails for a temporary reason', async () => {
    mockFresh.mockRejectedValueOnce(new Error('GitLab returned 502'));

    await expect(asSignedIn(() => withAccount(personalId, async () => 'ran'))).rejects.toThrow(
      /could not be refreshed now \(GitLab returned 502\); try again/,
    );
  });

  // The linked account was removed while its tokens were being refreshed.
  it('refuses a call when the named account disappears during its refresh', async () => {
    mockFresh.mockResolvedValueOnce(undefined);

    await expect(asSignedIn(() => withAccount(personalId, async () => 'ran'))).rejects.toThrow(
      `No account "${personalId}"`,
    );
  });

  it('names a non-error refresh failure in the retry hint', async () => {
    mockFresh.mockRejectedValueOnce('socket hang up');

    await expect(asSignedIn(() => withAccount(personalId, async () => 'ran'))).rejects.toThrow(
      /could not be refreshed now \(socket hang up\)/,
    );
  });

  // Without a signed-in request there is no authorization the named account belongs to.
  it('refuses a call naming an account without a signed-in request', async () => {
    const fn = jest.fn(async () => 'ran');

    await expect(withAccount(personalId, fn)).rejects.toThrow(AccountUnavailableError);
    expect(fn).not.toHaveBeenCalled();
    await expect(withAccount(undefined, async () => getTokenContext())).resolves.toBeUndefined();
  });

  // An account without an instance label is labelled with its instance's host.
  it('labels an account without an instance label by its host', async () => {
    await sessionStore.updateSession('linked-com', { instanceLabel: undefined });

    const accounts = await asSignedIn(() => listChatAccounts());

    expect(accounts.find((a) => a.id === personalId)?.label).toBe('alice-personal @ gitlab.com');
  });

  // Another person's linked account is never reachable by naming its id.
  it("never lists or runs as another session's linked accounts", async () => {
    await sessionStore.createSession(
      session({ id: 'stranger', gitlabUserId: 50, linkedToSessionId: 'someone-else' }),
    );
    const strangerId = accountProfileId('https://git.corp.example.com', 50);

    const accounts = await asSignedIn(() => listChatAccounts());

    expect(accounts.map((a) => a.id)).not.toContain(strangerId);
    await expect(asSignedIn(() => withAccount(strangerId, async () => 'ran'))).rejects.toThrow(
      AccountUnavailableError,
    );
  });

  it('unlinks an account, ends its GitLab grant and refuses later calls naming it', async () => {
    const removed = await asSignedIn(() => unlinkChatAccount(personalId));

    expect(removed).toEqual({
      id: personalId,
      label: 'alice-personal @ GitLab.com',
      instanceUrl: 'https://gitlab.com',
      username: 'alice-personal',
      primary: false,
    });
    expect(await sessionStore.getSession('linked-com')).toBeUndefined();
    expect(mockRevoke).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'linked-com' }),
      'com-gitlab',
      expect.anything(),
    );
    await expect(asSignedIn(() => withAccount(personalId, async () => 'ran'))).rejects.toThrow(
      AccountUnavailableError,
    );
  });

  // A link replaces the account's grant while the unlink is reading it: the grant the row
  // holds when it is removed is the one ended, so no grant stays authorized without a row.
  it('ends the grant a concurrent link stored before the account was removed', async () => {
    mockLiveToken.mockImplementationOnce(async (row) => {
      // Read first: the memory backend hands out the stored record, which the update changes.
      const read = row.gitlabAccessToken;
      await sessionStore.updateSession('linked-com', {
        gitlabAccessToken: 'replaced-token',
        gitlabRefreshToken: 'replaced-refresh',
      });
      return read;
    });

    await asSignedIn(() => unlinkChatAccount(personalId));

    expect(await sessionStore.getSession('linked-com')).toBeUndefined();
    expect(mockRevoke).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'linked-com' }),
      'replaced-token',
      expect.anything(),
    );
  });

  // Another chat unlinked the account first, before or during the refresh of its token: it
  // is gone, and that unlink ended its grant.
  it('reports an account another chat unlinked first without ending a grant', async () => {
    const getSession = sessionStore.getSession.bind(sessionStore);
    const lookup = jest
      .spyOn(sessionStore, 'getSession')
      .mockImplementationOnce(getSession)
      .mockImplementationOnce(async () => undefined);
    try {
      await asSignedIn(() => unlinkChatAccount(personalId));
    } finally {
      lookup.mockRestore();
    }
    expect(mockRevoke).not.toHaveBeenCalled();

    // The lookup above only pretended the account was gone; now it goes during the refresh.
    mockLiveToken.mockImplementationOnce(async (row) => {
      const read = row.gitlabAccessToken;
      await sessionStore.deleteSession('linked-com');
      return read;
    });
    await asSignedIn(() => unlinkChatAccount(personalId));

    expect(mockRevoke).not.toHaveBeenCalled();
  });

  // The account is removed; a lease that cannot be released expires on its own.
  it('unlinks the account when its lease cannot be released', async () => {
    const release = jest
      .spyOn(sessionStore, 'releaseGitLabRefresh')
      .mockRejectedValueOnce(new Error('database unavailable'));
    try {
      await asSignedIn(() => unlinkChatAccount(personalId));
    } finally {
      release.mockRestore();
    }

    expect(await sessionStore.getSession('linked-com')).toBeUndefined();
    expect(mockRevoke).toHaveBeenCalled();
  });

  // A link or a token refresh holding the account's lease finishes before the unlink removes
  // the row; one that never lets go makes the unlink ask for a retry and keep the account.
  it('keeps the account when its lease stays held elsewhere', async () => {
    jest.useFakeTimers();
    try {
      await sessionStore.claimGitLabRefresh(
        'linked-com',
        personal.gitlabRefreshToken,
        Date.now(),
        Date.now() + 60_000,
      );
      const unlink = asSignedIn(() => unlinkChatAccount(personalId));
      const settled = expect(unlink).rejects.toThrow('being changed elsewhere');
      await jest.runAllTimersAsync();
      await settled;
    } finally {
      jest.useRealTimers();
    }

    expect(await sessionStore.getSession('linked-com')).toBeDefined();
    expect(mockRevoke).not.toHaveBeenCalled();
  });

  it('refuses to unlink the account the connection signed in with', async () => {
    await expect(asSignedIn(() => unlinkChatAccount(primaryId))).rejects.toThrow(
      'cannot be unlinked',
    );
  });

  // A database package older than the server keeps no linked accounts: the list holds the
  // connection's own account only.
  it('lists only the signed-in account when the storage cannot keep linked accounts', async () => {
    const backend = (sessionStore as unknown as { backend: Record<string, unknown> }).backend;
    backend.getLinkedSessions = undefined;
    try {
      const accounts = await asSignedIn(() => listChatAccounts());

      expect(accounts.map((a) => a.id)).toEqual([primaryId]);
    } finally {
      delete backend.getLinkedSessions;
    }
  });

  // A database package older than the server has no linked accounts; unlinking says so
  // instead of failing on the missing storage method.
  it('refuses to unlink when the session storage cannot keep linked accounts', async () => {
    const backend = (sessionStore as unknown as { backend: Record<string, unknown> }).backend;
    backend.getLinkedSessions = undefined;
    try {
      await expect(asSignedIn(() => unlinkChatAccount(personalId))).rejects.toThrow(
        new AccountUnavailableError(
          'The session storage of this server cannot keep linked accounts; update the database package.',
        ),
      );
    } finally {
      delete backend.getLinkedSessions;
    }
  });

  it('reports a connection that is not signed in', async () => {
    await expect(listChatAccounts()).rejects.toThrow('not signed in');
  });
});

describe('accounts with a static token', () => {
  const originalEnv = process.env;

  beforeAll(async () => {
    InstanceRegistry.getInstance().reset();
    await InstanceRegistry.getInstance().initialize();
  });

  beforeEach(() => {
    mockOAuth = false;
    process.env = { ...originalEnv, COM_TOKEN: 'com-pat' };
  });

  afterAll(() => {
    process.env = originalEnv;
    InstanceRegistry.getInstance().reset();
  });

  it('lists the server token first and each configured instance with a set token', async () => {
    const accounts = await listChatAccounts();

    expect(accounts).toEqual([
      {
        id: 'https://git.corp.example.com',
        // The server's instance carries the label it is configured with.
        label: 'Corporate GitLab',
        instanceUrl: 'https://git.corp.example.com',
        primary: true,
      },
      {
        id: 'https://gitlab.com',
        label: 'GitLab.com',
        instanceUrl: 'https://gitlab.com',
        primary: false,
      },
    ]);
  });

  it('keys each instance by the settings key of its token', async () => {
    const accounts = await routableAccounts();

    expect(accounts.map((account) => account.settingsKey)).toEqual([
      resolveCaller(undefined, 'https://git.corp.example.com').accountKey,
      resolveCaller(undefined, 'https://gitlab.com').accountKey,
    ]);
  });

  // Before the instance configuration is loaded only the server's own token is known, named
  // by its host.
  it('lists only the server token before the instances are configured', async () => {
    InstanceRegistry.getInstance().reset();
    try {
      const accounts = await listChatAccounts();

      expect(accounts).toEqual([
        expect.objectContaining({
          id: 'https://git.corp.example.com',
          label: 'git.corp.example.com',
          primary: true,
        }),
      ]);
    } finally {
      await InstanceRegistry.getInstance().initialize();
    }
  });

  it('runs a call naming a configured instance with its token, and others with the server token', async () => {
    const named = await withAccount('https://gitlab.com', async () => currentTokenAccount());
    const own = await withAccount('https://git.corp.example.com', async () =>
      currentTokenAccount(),
    );
    const unnamed = await withAccount(undefined, async () => currentTokenAccount());

    expect(named).toEqual({ instanceUrl: 'https://gitlab.com', token: 'com-pat' });
    expect(own).toBeUndefined();
    expect(unnamed).toBeUndefined();
  });

  it('refuses a call naming an instance that lost its token', async () => {
    delete process.env.COM_TOKEN;

    await expect(withAccount('https://gitlab.com', async () => 'ran')).rejects.toThrow(
      'No account "https://gitlab.com"',
    );
  });

  it('gives each instance its own token', () => {
    expect(configuredInstanceToken('https://git.corp.example.com/')).toBe('corp-token');
    expect(configuredInstanceToken('https://gitlab.com')).toBe('com-pat');
    expect(configuredInstanceToken('https://gl.unset.example.com')).toBeUndefined();
    expect(configuredInstanceToken('https://unknown.example.com')).toBeUndefined();
  });

  // A token variable that is set but empty holds no token: the instance is not offered and
  // its requests carry none.
  it('gives no token to an instance whose token variable is empty', async () => {
    process.env.COM_TOKEN = '';

    expect(configuredInstanceToken('https://gitlab.com')).toBeUndefined();
    const accounts = await listChatAccounts();
    expect(accounts.map((account) => account.id)).toEqual(['https://git.corp.example.com']);
  });

  // A request belongs to the configured instance its URL starts with, segment-wise, so a
  // look-alike host or path never borrows another instance's token.
  it('finds the configured instance of a request URL', () => {
    expect(configuredInstanceFor('https://gitlab.com/api/v4/version')).toBe('https://gitlab.com');
    expect(configuredInstanceFor('https://git.corp.example.com')).toBe(
      'https://git.corp.example.com',
    );
    expect(configuredInstanceFor('https://gitlab.com?private_token=x')).toBe('https://gitlab.com');
    expect(configuredInstanceFor('https://gitlab.com.evil.example/api/v4')).toBeUndefined();
    expect(configuredInstanceFor('https://gitlab.community/api/v4')).toBeUndefined();
    expect(configuredInstanceFor('https://unknown.example.com/api/v4')).toBeUndefined();
  });

  it('has no linked accounts to unlink', async () => {
    await expect(unlinkChatAccount('https://gitlab.com')).rejects.toThrow(
      'static token has no linked accounts',
    );
  });
});
