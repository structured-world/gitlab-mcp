/**
 * Schema definitions for manage_context tool
 *
 * CQRS pattern with 6 actions:
 * - show: Display current context (Query)
 * - list_presets: List available presets (Query)
 * - whoami: Token introspection and capability discovery (Query)
 * - list_accounts: GitLab accounts this connection can use (Query)
 * - link_account: Sign in with another account and link it (Command)
 * - unlink_account: Remove a linked account (Command)
 */

import { z } from 'zod';

// ============================================================================
// Action Schemas
// ============================================================================

/**
 * Show current context - returns the effective configuration of the caller
 */
const ShowContextSchema = z.object({
  action: z
    .literal('show')
    .describe('Display current context including host, preset, scope, and mode'),
  account: z
    .string()
    .min(1)
    .optional()
    .describe(
      "Account id from list_accounts whose context to show; default: the connection's own account",
    ),
});

/**
 * List available presets (built-in + user-defined)
 */
const ListPresetsSchema = z.object({
  action: z.literal('list_presets').describe('List all available presets with descriptions'),
});

/**
 * Get current authentication status, token capabilities, and server configuration.
 * Re-introspects the token to detect permission changes and automatically refreshes
 * available tools if scopes have changed. Use to diagnose access issues or verify
 * that new token permissions are active.
 */
const WhoamiSchema = z.object({
  action: z
    .literal('whoami')
    .describe(
      'Get authentication status, token capabilities, and server configuration. ' +
        'Re-introspects token to detect permission changes - if scopes changed, ' +
        'automatically refreshes available tools (scopesRefreshed=true in response). ' +
        'Use to diagnose access issues or verify new token permissions are active.',
    ),
});

const ListAccountsSchema = z.object({
  action: z
    .literal('list_accounts')
    .describe(
      "List the GitLab accounts this connection can use, on one or several instances. With more than one, a tool call names the one it works with in its 'account' argument",
    ),
});

const LinkAccountSchema = z.object({
  action: z
    .literal('link_account')
    .describe(
      'Sign in with another GitLab account, on this or another configured instance, and link it to this connection. Returns a sign-in link the user opens in the browser',
    ),
  instance: z
    .string()
    .optional()
    .describe(
      "Instance URL of the account to link (e.g. 'https://gitlab.com'); default: this connection's instance",
    ),
});

const UnlinkAccountSchema = z.object({
  action: z
    .literal('unlink_account')
    .describe('Remove a linked account from this connection and revoke its OAuth grant'),
  account: z.string().min(1).describe('Account id from list_accounts'),
});

// ============================================================================
// Combined Schema (Discriminated Union)
// ============================================================================

/**
 * ManageContextSchema - discriminated union of all context management actions
 */
export const ManageContextSchema = z.discriminatedUnion('action', [
  ShowContextSchema,
  ListPresetsSchema,
  WhoamiSchema,
  ListAccountsSchema,
  LinkAccountSchema,
  UnlinkAccountSchema,
]);

// ============================================================================
// TypeScript Types
// ============================================================================

export type ManageContextInput = z.infer<typeof ManageContextSchema>;
export type ShowContextInput = z.infer<typeof ShowContextSchema>;
export type ListPresetsInput = z.infer<typeof ListPresetsSchema>;
export type WhoamiInput = z.infer<typeof WhoamiSchema>;
export type LinkAccountInput = z.infer<typeof LinkAccountSchema>;
export type UnlinkAccountInput = z.infer<typeof UnlinkAccountSchema>;
