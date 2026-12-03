/**
 * manage_context actions for the GitLab accounts of a connection: list them, link another
 * through the browser, unlink one.
 */

import {
  inputRequired,
  inputResponse,
  type InputRequiredResult,
} from '@modelcontextprotocol/server';
import { z } from 'zod';
import { ChatAccount, listChatAccounts, unlinkChatAccount } from '../../accounts/chat-accounts';
import { startAccountLink } from '../../accounts/link';
import { currentCaller } from '../../configuration/caller';
import { HANDLER_TIMEOUT_MS } from '../../config';
import { currentMcpServer, currentRequestRound, type RequestRound } from '../../mcp-server-context';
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

/** A started link as the user sees it. */
const StartedLinkSchema = z.object({
  url: z.string(),
  instanceUrl: z.string(),
  instanceLabel: z.string().optional(),
  expiresAt: z.string(),
});
type StartedLink = z.infer<typeof StartedLinkSchema>;

/** Key of the request to open the sign-in page among a round's input requests. */
const OPEN_LINK = 'open_link';

function linkResult(link: StartedLink, opened: boolean): AccountLinkResult {
  const instance = link.instanceLabel ?? link.instanceUrl;
  return {
    ...link,
    opened,
    message:
      (opened ? 'The sign-in page is open. ' : 'Open the link in the browser to sign in. ') +
      `GitLab first confirms your own account, then you sign in with the account to link on ${instance}. ` +
      'The link works once and for 10 minutes; afterwards list_accounts shows the new account.',
  };
}

function signInMessage(link: StartedLink): string {
  const instance = link.instanceLabel ?? link.instanceUrl;
  return `Sign in to ${instance} with the GitLab account to link to this connection.`;
}

/**
 * The link of a 2026-07-28 client, asked to open through the round's input requests: the
 * first call starts it and returns the request, the repeated call carries the answer and the
 * link back. The echoed link only shapes the text returned to the same client; the link
 * itself is bound to the connection on the server, so an altered echo grants nothing.
 *
 * It needs no origin to be announced: only an HTTP request carries the OAuth session a link
 * starts from (stdio has none, and startAccountLink refuses it), and on completion
 * notifyToolsListChanged reaches every 2026-07-28 HTTP client through its listen stream.
 */
async function linkThroughInputRequest(
  input: LinkAccountInput,
  round: RequestRound,
): Promise<AccountLinkResult | InputRequiredResult> {
  let echoed: StartedLink | undefined;
  try {
    const parsed =
      round.requestState === undefined
        ? undefined
        : StartedLinkSchema.safeParse(JSON.parse(round.requestState));
    echoed = parsed?.success ? parsed.data : undefined;
  } catch {
    echoed = undefined;
  }
  if (echoed) {
    const answer = inputResponse(round.inputResponses, OPEN_LINK);
    return linkResult(echoed, answer.kind === 'elicit' && answer.action === 'accept');
  }
  const started = await startAccountLink(input.instance);
  const link: StartedLink = {
    url: started.url,
    instanceUrl: started.instanceUrl,
    instanceLabel: started.instanceLabel,
    expiresAt: new Date(started.expiresAt).toISOString(),
  };
  if (currentMcpServer()?.getClientCapabilities()?.elicitation?.url === undefined)
    return linkResult(link, false);
  return inputRequired({
    inputRequests: {
      [OPEN_LINK]: inputRequired.elicitUrl({ message: signInMessage(link), url: link.url }),
    },
    requestState: JSON.stringify(link),
  });
}

/**
 * Ask the client to open the sign-in link (MCP URL elicitation) when it can; the link is
 * returned either way for the user to open. A 2025 chat may be told when the sign-in
 * completes (best effort, see `notifyElicitationComplete`); a 2026-07-28 request carries no
 * chat to tell, and its client asks for the outcome itself.
 */
export async function handleLinkAccount(
  input: LinkAccountInput,
): Promise<AccountLinkResult | InputRequiredResult> {
  const round = currentRequestRound();
  if (round?.modern) return linkThroughInputRequest(input, round);
  const server = currentMcpServer();
  const opensLinks = server?.getClientCapabilities()?.elicitation?.url !== undefined;
  const elicitationId = opensLinks ? generateRandomString(16) : undefined;
  const mcpSessionId = chatSessionId();
  // The chat is told of its new tool list whether or not its client opens the link.
  const link = await startAccountLink(
    input.instance,
    mcpSessionId ? { mcpSessionId, ...(elicitationId ? { elicitationId } : {}) } : undefined,
  );
  const started: StartedLink = {
    url: link.url,
    instanceUrl: link.instanceUrl,
    instanceLabel: link.instanceLabel,
    expiresAt: new Date(link.expiresAt).toISOString(),
  };
  let opened = false;
  if (server && elicitationId) {
    try {
      const answer = await server.elicitInput(
        { mode: 'url', message: signInMessage(started), url: link.url, elicitationId },
        { timeout: LINK_ELICITATION_WAIT_MS },
      );
      opened = answer.action === 'accept';
    } catch (error: unknown) {
      logDebug('URL elicitation for account linking failed', { err: error });
    }
  }
  return linkResult(started, opened);
}

export async function handleUnlinkAccount(input: UnlinkAccountInput): Promise<AccountChangeResult> {
  const account = await unlinkChatAccount(input.account);
  // One account fewer may drop the `account` argument from the tools.
  const session = chatSessionId();
  const { getSessionManager } = await import('../../session-manager');
  await getSessionManager().notifyToolsListChanged(session ? [session] : []);
  return {
    success: true,
    account,
    message: `${account.label} is no longer linked; this server's access to it (its OAuth grant) was revoked.`,
  };
}
