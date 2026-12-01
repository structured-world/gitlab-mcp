/**
 * manage_context account actions: the accounts are listed and unlinked for the request's
 * authorization, and a link is opened by the client when it supports URL elicitation and
 * returned either way.
 */

jest.mock('../../../../src/accounts/chat-accounts', () => ({
  listChatAccounts: jest.fn(),
  unlinkChatAccount: jest.fn(),
}));

jest.mock('../../../../src/accounts/link', () => ({ startAccountLink: jest.fn() }));

const mockToolsListChanged = jest.fn();
jest.mock('../../../../src/session-manager', () => ({
  getSessionManager: () => ({ notifyToolsListChanged: mockToolsListChanged }),
}));

import { isInputRequiredResult, type Server } from '@modelcontextprotocol/server';
import {
  handleLinkAccount,
  handleListAccounts,
  handleUnlinkAccount,
  type AccountLinkResult,
} from '../../../../src/entities/context/accounts';
import { listChatAccounts, unlinkChatAccount } from '../../../../src/accounts/chat-accounts';
import { startAccountLink } from '../../../../src/accounts/link';
import { runWithCaller, type Caller } from '../../../../src/configuration/caller';
import { runWithMcpServer, type RequestRound } from '../../../../src/mcp-server-context';
import { HANDLER_TIMEOUT_MS } from '../../../../src/config';

const mockList = listChatAccounts as jest.MockedFunction<typeof listChatAccounts>;
const mockUnlink = unlinkChatAccount as jest.MockedFunction<typeof unlinkChatAccount>;
const mockStart = startAccountLink as jest.MockedFunction<typeof startAccountLink>;

const personal = {
  id: 'gitlab:personal',
  label: 'alice-personal @ GitLab.com',
  instanceUrl: 'https://gitlab.com',
  primary: false,
};

function caller(sessionKey: string): Caller {
  return {
    accountKey: 'gitlab:https://git.corp.example.com#7',
    sessionKey,
    accountLabel: 'alice',
    instanceUrl: 'https://git.corp.example.com',
    oauth: true,
  };
}

function fakeServer(capabilities: Record<string, unknown> = {}) {
  return {
    sendToolListChanged: jest.fn().mockResolvedValue(undefined),
    getClientCapabilities: jest.fn(() => capabilities),
    elicitInput: jest.fn(),
  };
}

function inChat<T>(
  sessionKey: string,
  server: ReturnType<typeof fakeServer>,
  fn: () => Promise<T>,
  round?: RequestRound,
) {
  return runWithMcpServer(
    server as unknown as Server,
    () => runWithCaller(caller(sessionKey), fn),
    undefined,
    round,
  );
}

/** The link a call answered with; a request for input fails the test. */
async function linked(result: Promise<unknown>): Promise<AccountLinkResult> {
  const value = await result;
  expect(isInputRequiredResult(value)).toBe(false);
  return value as AccountLinkResult;
}

describe('manage_context account actions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("lists the accounts of the request's authorization", async () => {
    mockList.mockResolvedValue([personal]);

    expect(await inChat('chat-1', fakeServer(), () => handleListAccounts())).toEqual([personal]);
    expect(mockList).toHaveBeenCalledWith();
  });

  describe('link_account', () => {
    const start = {
      url: 'https://git.corp.example.com/oauth/authorize?state=abc',
      instanceUrl: 'https://gitlab.com',
      instanceLabel: 'GitLab.com',
      expiresAt: Date.UTC(2026, 9, 17, 12, 10),
    };

    beforeEach(() => {
      mockStart.mockResolvedValue(start);
    });

    it('asks the client to open the sign-in link when it supports URL elicitation', async () => {
      const server = fakeServer({ elicitation: { url: {} } });
      server.elicitInput.mockResolvedValue({ action: 'accept' });

      const result = await linked(
        inChat('chat-1', server, () =>
          handleLinkAccount({ action: 'link_account', instance: 'https://gitlab.com' }),
        ),
      );

      // The link keeps the elicitation and the chat that asked, to tell it when it completes.
      const [, elicitation] = mockStart.mock.calls[0];
      expect(mockStart).toHaveBeenCalledWith('https://gitlab.com', {
        mcpSessionId: 'chat-1',
        elicitationId: expect.any(String),
      });
      expect(server.elicitInput).toHaveBeenCalledWith(
        expect.objectContaining({
          mode: 'url',
          url: start.url,
          elicitationId: elicitation?.elicitationId,
        }),
        expect.anything(),
      );
      expect(result).toMatchObject({
        url: start.url,
        instanceUrl: 'https://gitlab.com',
        expiresAt: '2026-10-17T12:10:00.000Z',
        opened: true,
      });
      expect(result.message).toContain('The sign-in page is open');
    });

    // An instance without a label is named by its URL in the sign-in text.
    it('names an instance without a label by its URL', async () => {
      mockStart.mockResolvedValueOnce({ ...start, instanceLabel: undefined });

      const result = await linked(
        inChat('chat-1', fakeServer(), () => handleLinkAccount({ action: 'link_account' })),
      );

      expect(result.message).toContain('on https://gitlab.com');
    });

    // A URL elicitation is answered once the user consents to open the link; a client that
    // holds it until the sign-in ends must not hold the tool call past its own timeout.
    it('bounds the wait for the client to open the link below the tool timeout', async () => {
      const server = fakeServer({ elicitation: { url: {} } });
      server.elicitInput.mockResolvedValue({ action: 'accept' });

      await inChat('chat-1', server, () => handleLinkAccount({ action: 'link_account' }));

      const options = server.elicitInput.mock.calls[0][1] as { timeout?: number } | undefined;
      expect(options?.timeout).toBeGreaterThan(0);
      expect(options?.timeout).toBeLessThan(HANDLER_TIMEOUT_MS);
    });

    it('returns the link for the user when the client cannot open it', async () => {
      const server = fakeServer({ elicitation: { form: {} } });

      const result = await linked(
        inChat('chat-1', server, () => handleLinkAccount({ action: 'link_account' })),
      );

      // No elicitation to complete later, but the chat is still told of its new tool list:
      // linking adds the `account` argument it would otherwise not know about.
      expect(mockStart).toHaveBeenCalledWith(undefined, { mcpSessionId: 'chat-1' });
      expect(server.elicitInput).not.toHaveBeenCalled();
      expect(result).toMatchObject({ url: start.url, opened: false });
      expect(result.message).toContain('Open the link in the browser');
    });

    it('returns the link when the user declines or the elicitation fails', async () => {
      const declining = fakeServer({ elicitation: { url: {} } });
      declining.elicitInput.mockResolvedValue({ action: 'decline' });
      const failing = fakeServer({ elicitation: { url: {} } });
      failing.elicitInput.mockRejectedValue(new Error('client went away'));

      const declined = await linked(
        inChat('chat-1', declining, () => handleLinkAccount({ action: 'link_account' })),
      );
      const failed = await linked(
        inChat('chat-1', failing, () => handleLinkAccount({ action: 'link_account' })),
      );

      expect(declined.opened).toBe(false);
      expect(failed.opened).toBe(false);
      expect(failed.url).toBe(start.url);
    });

    // A 2026-07-28 request has no server-to-client requests: the call returns the request
    // to open the page, and the client calls again with the answer and the echoed link.
    describe('on the 2026-07-28 protocol', () => {
      const link = {
        url: start.url,
        instanceUrl: start.instanceUrl,
        instanceLabel: start.instanceLabel,
        expiresAt: '2026-10-17T12:10:00.000Z',
      };
      const opensLinks = () => fakeServer({ elicitation: { url: {} } });

      it('asks for the sign-in page to be opened through the round', async () => {
        const server = opensLinks();

        const result = await inChat(
          'stdio',
          server,
          () => handleLinkAccount({ action: 'link_account', instance: 'https://gitlab.com' }),
          { modern: true },
        );

        // No chat to tell later: the client learns the outcome on the repeated call.
        expect(mockStart).toHaveBeenCalledWith('https://gitlab.com');
        expect(server.elicitInput).not.toHaveBeenCalled();
        expect(isInputRequiredResult(result)).toBe(true);
        expect(result).toMatchObject({
          inputRequests: {
            open_link: {
              method: 'elicitation/create',
              params: {
                mode: 'url',
                url: start.url,
                message: expect.stringContaining('GitLab.com'),
              },
            },
          },
        });
        expect(JSON.parse((result as { requestState: string }).requestState)).toEqual(link);
      });

      it.each([
        ['accept', true],
        ['decline', false],
      ] as const)('reports the echoed link once the user answered %s', async (action, opened) => {
        const result = await linked(
          inChat('stdio', opensLinks(), () => handleLinkAccount({ action: 'link_account' }), {
            modern: true,
            requestState: JSON.stringify(link),
            inputResponses: { open_link: { action } },
          }),
        );

        // The repeated call starts no second link.
        expect(mockStart).not.toHaveBeenCalled();
        expect(result).toMatchObject({ ...link, opened });
      });

      it('names an instance without a label by its URL in the request to open the page', async () => {
        mockStart.mockResolvedValueOnce({ ...start, instanceLabel: undefined });

        const result = await inChat(
          'stdio',
          opensLinks(),
          () => handleLinkAccount({ action: 'link_account' }),
          { modern: true },
        );

        expect(result).toMatchObject({
          inputRequests: {
            open_link: { params: { message: expect.stringContaining('https://gitlab.com') } },
          },
        });
      });

      it('returns the link at once to a client that cannot open pages', async () => {
        const result = await linked(
          inChat('stdio', fakeServer(), () => handleLinkAccount({ action: 'link_account' }), {
            modern: true,
          }),
        );

        expect(result).toMatchObject({ ...link, opened: false });
      });

      // An echo that is not a link the server started is not trusted as one.
      it.each(['not json', JSON.stringify({ url: 1 })])(
        'starts a new link for a malformed echo %j',
        async (requestState) => {
          const result = await inChat(
            'stdio',
            opensLinks(),
            () => handleLinkAccount({ action: 'link_account' }),
            { modern: true, requestState },
          );

          expect(mockStart).toHaveBeenCalledTimes(1);
          expect(isInputRequiredResult(result)).toBe(true);
        },
      );
    });
  });

  // Revoking the grant ends this server's access, not a browser sign-in; the message says so.
  it('unlinks an account and says its OAuth grant was revoked', async () => {
    mockUnlink.mockResolvedValue(personal);

    const result = await inChat('chat-1', fakeServer(), () =>
      handleUnlinkAccount({ action: 'unlink_account', account: personal.id }),
    );

    expect(mockUnlink).toHaveBeenCalledWith(personal.id);
    // One account fewer may drop the `account` argument from that chat's tools.
    expect(mockToolsListChanged).toHaveBeenCalledWith(['chat-1']);
    expect(result.message).toBe(
      "alice-personal @ GitLab.com is no longer linked; this server's access to it (its OAuth grant) was revoked.",
    );
  });

  // Without a chat the change still reaches the clients listening for tool list changes.
  it('announces the change to no particular chat when the request has none', async () => {
    mockUnlink.mockResolvedValue(personal);

    await handleUnlinkAccount({ action: 'unlink_account', account: personal.id });

    expect(mockToolsListChanged).toHaveBeenCalledWith([]);
  });
});
