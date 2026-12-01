/**
 * manage_context actions for the GitLab accounts of a connection: list them, link another
 * through the browser, unlink one.
 */

import { ChatAccount, listChatAccounts, unlinkChatAccount } from '../../accounts/chat-accounts';
import { startAccountLink } from '../../accounts/link';
import { currentCaller } from '../../configuration/caller';
import { HANDLER_TIMEOUT_MS } from '../../config';
import { currentMcpServer } from '../../mcp-server-context';
import { generateRandomString } from '../../oauth/token-utils';
import { logDebug } from '../../logger';
import type { LinkAccountInput, UnlinkAccountInput } from './schema';

export interface AccountChangeResult {
  success: boolean;
  account: ChatAccount;
  message: string;
}

export interface AccountLinkResult {
  url: string;
  instanceUrl: string;
  instanceLabel?: string;
  expiresAt: string;
  /** Whether the client opened the link for the user (URL elicitation). */
  opened: boolean;
  message: string;
}

/** MCP session of the call, where a completed sign-in may be announced; none on stdio. */
function chatSessionId(): string | undefined {
  return currentCaller()?.sessionKey;
}

export async function handleListAccounts(): Promise<ChatAccount[]> {
  return listChatAccounts();
}

/**
 * How long the client may take to answer the URL elicitation. Its answer is the user's
 * consent to open the link, not the end of the sign-in; a client that holds it longer must
 * not hold the tool call past its timeout, and the link is returned either way.
 */
const LINK_ELICITATION_WAIT_MS = Math.min(30_000, HANDLER_TIMEOUT_MS / 2);

/**
 * Ask the client to open the sign-in link (MCP URL elicitation) when it can; the link is
 * returned either way for the user to open. The chat may be told when the sign-in completes
 * (best effort, see `notifyElicitationComplete`).
 */
export async function handleLinkAccount(input: LinkAccountInput): Promise<AccountLinkResult> {
  const server = currentMcpServer();
  const opensLinks = server?.getClientCapabilities()?.elicitation?.url !== undefined;
  const elicitationId = opensLinks ? generateRandomString(16) : undefined;
  const mcpSessionId = chatSessionId();
  const link = await startAccountLink(
    input.instance,
    elicitationId && mcpSessionId ? { mcpSessionId, elicitationId } : undefined,
  );
  const instance = link.instanceLabel ?? link.instanceUrl;
  let opened = false;
  if (server && elicitationId) {
    try {
      const answer = await server.elicitInput(
        {
          mode: 'url',
          message: `Sign in to ${instance} with the GitLab account to link to this connection.`,
          url: link.url,
          elicitationId,
        },
        { timeout: LINK_ELICITATION_WAIT_MS },
      );
      opened = answer.action === 'accept';
    } catch (error: unknown) {
      logDebug('URL elicitation for account linking failed', { err: error });
    }
  }
  return {
    url: link.url,
    instanceUrl: link.instanceUrl,
    instanceLabel: link.instanceLabel,
    expiresAt: new Date(link.expiresAt).toISOString(),
    opened,
    message:
      (opened ? 'The sign-in page is open. ' : 'Open the link in the browser to sign in. ') +
      `GitLab first confirms your own account, then you sign in with the account to link on ${instance}. ` +
      'The link works once and for 10 minutes; afterwards list_accounts shows the new account.',
  };
}

export async function handleUnlinkAccount(input: UnlinkAccountInput): Promise<AccountChangeResult> {
  const account = await unlinkChatAccount(input.account);
  return {
    success: true,
    account,
    message: `${account.label} is no longer linked; this server's access to it (its OAuth grant) was revoked.`,
  };
}
