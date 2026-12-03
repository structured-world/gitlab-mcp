/**
 * Handlers for manage_context tool actions
 *
 * Each handler corresponds to an action in ManageContextSchema.
 */

import type { InputRequiredResult } from '@modelcontextprotocol/server';
import { getContextManager } from './context-manager';
import { ListPresetsInput, ManageContextInput, ShowContextInput, WhoamiInput } from './schema';
import { PresetInfo, SessionContext, WhoamiResult } from './types';
import { executeWhoami } from './whoami';
import {
  AccountChangeResult,
  AccountLinkResult,
  handleLinkAccount,
  handleListAccounts,
  handleUnlinkAccount,
} from './accounts';
import type { ChatAccount } from '../../accounts/chat-accounts';

/**
 * Handle show action - return current context
 */
export async function handleShowContext(_input: ShowContextInput): Promise<SessionContext> {
  const manager = getContextManager();
  return manager.getContext();
}

/**
 * Handle list_presets action - return available presets
 */
export async function handleListPresets(_input: ListPresetsInput): Promise<PresetInfo[]> {
  const manager = getContextManager();
  return manager.listPresets();
}

/**
 * Handle whoami action - return authentication status and capabilities
 */
export async function handleWhoami(_input: WhoamiInput): Promise<WhoamiResult> {
  return executeWhoami();
}

/**
 * Main handler dispatcher for manage_context tool
 */
export async function handleManageContext(
  input: ManageContextInput,
): Promise<
  | SessionContext
  | PresetInfo[]
  | WhoamiResult
  | ChatAccount[]
  | AccountChangeResult
  | AccountLinkResult
  | InputRequiredResult
> {
  switch (input.action) {
    case 'show':
      return handleShowContext(input);
    case 'list_presets':
      return handleListPresets(input);
    case 'whoami':
      return handleWhoami(input);
    case 'list_accounts':
      return handleListAccounts();
    case 'link_account':
      return handleLinkAccount(input);
    case 'unlink_account':
      return handleUnlinkAccount(input);
    /* istanbul ignore next -- unreachable with Zod discriminatedUnion */
    default:
      throw new Error(`Unknown action: ${(input as { action: string }).action}`);
  }
}
