/**
 * Context types of manage_context: the caller's effective configuration, its accounts and
 * its token.
 */

import { ScopeConfig } from '../../profiles/types';

/**
 * Runtime scope information with detection metadata
 */
export interface RuntimeScope {
  /** Detected type of the namespace */
  type: 'project' | 'group';
  /** The primary namespace path (for single scope) */
  path: string;
  /** Additional paths when multiple projects/groups are configured */
  additionalPaths?: string[];
  /** Whether subgroups are included (for group scope) */
  includeSubgroups: boolean;
  /** Whether the account settings chose this scope (false: the preset defines it) */
  detected: boolean;
}

/** The caller's effective context: operator configuration narrowed by the account. */
export interface SessionContext {
  /** GitLab hostname */
  host: string;
  /** Full GitLab API URL */
  apiUrl: string;
  /** Current preset name */
  presetName?: string;
  /** Read-only mode status */
  readOnly: boolean;
  /** Tool groups off, by the account or its preset */
  disabledToolGroups?: string[];
  /** Current scope restriction */
  scope?: RuntimeScope;
  /** OAuth mode indicator */
  oauthMode: boolean;
}

/**
 * Extended preset info for listing (includes scope if set)
 */
export interface PresetInfo {
  name: string;
  description?: string;
  readOnly: boolean;
  isBuiltIn: boolean;
  scope?: ScopeConfig;
  features?: Record<string, boolean>;
}

// ============================================================================
// Whoami Types
// ============================================================================

/**
 * Token type classification
 */
export type WhoamiTokenType =
  'personal_access_token' | 'project_access_token' | 'group_access_token' | 'oauth' | 'unknown';

/**
 * User identity information
 */
export interface WhoamiUserInfo {
  /** GitLab user ID */
  id: number;
  /** GitLab username */
  username: string;
  /** Full display name */
  name: string;
  /** User email (if accessible) */
  email?: string;
  /** Avatar URL */
  avatarUrl?: string;
  /** Whether the user holds the admin role (does not imply admin endpoints work) */
  isAdmin?: boolean;
  /**
   * Whether admin-mode elevation is currently active, i.e. admin endpoints
   * actually succeed. An admin role with `adminModeActive: false` still gets 403
   * on admin endpoints (no elevation, or OAuth which cannot elevate). `undefined`
   * when not probed (OAuth) or detection failed.
   */
  adminModeActive?: boolean;
  /** User account state */
  state: 'active' | 'blocked' | 'deactivated';
}

/**
 * Token information
 */
export interface WhoamiTokenInfo {
  /** Token type classification */
  type: WhoamiTokenType;
  /** Token name (if available) */
  name: string | null;
  /** Token scopes */
  scopes: string[];
  /** Token expiration date (ISO string or null if never expires) */
  expiresAt: string | null;
  /** Days until token expires (negative if expired, null if never expires) */
  daysUntilExpiry: number | null;
  /** Whether token is currently valid */
  isValid: boolean;
  /** Whether token has GraphQL API access (api or read_api scope) */
  hasGraphQLAccess: boolean;
  /** Whether token has write access (api scope) */
  hasWriteAccess: boolean;
}

/**
 * Server configuration information
 */
export interface WhoamiServerInfo {
  /** GitLab hostname */
  host: string;
  /** Full API URL */
  apiUrl: string;
  /** GitLab version string */
  version: string;
  /** GitLab tier (free/premium/ultimate) */
  tier: 'free' | 'premium' | 'ultimate' | 'unknown';
  /** GitLab edition (EE/CE) */
  edition: 'EE' | 'CE' | 'unknown';
  /** Whether server is in read-only mode */
  readOnlyMode: boolean;
  /** Whether OAuth is enabled for this server */
  oauthEnabled: boolean;
}

/**
 * Tool filtering statistics - explains why tools may be unavailable
 */
export interface WhoamiCapabilities {
  /** Whether browse/read operations are available */
  canBrowse: boolean;
  /** Whether manage/write operations are available */
  canManage: boolean;
  /** Whether GraphQL API is accessible */
  canAccessGraphQL: boolean;
  /** Number of tools currently available */
  availableToolCount: number;
  /** Total number of registered tools (before filtering) */
  totalToolCount: number;
  /** Tools filtered due to insufficient token scopes */
  filteredByScopes: number;
  /** Tools filtered due to read-only mode */
  filteredByReadOnly: number;
  /** Tools filtered due to GitLab tier restrictions */
  filteredByTier: number;
  /** Tools filtered due to denied tools regex */
  filteredByDeniedRegex: number;
  /** Tools filtered due to all actions being denied */
  filteredByActionDenial: number;
  /** Tools filtered due to inactive admin-mode elevation */
  filteredByAdmin: number;
}

/**
 * Recommendation action type
 */
export type WhoamiRecommendationAction =
  | 'create_new_token'
  | 'add_scope'
  | 'enable_oauth'
  | 'contact_admin'
  | 'enable_admin_mode'
  | 'renew_token';

/**
 * Actionable recommendation for improving access
 */
export interface WhoamiRecommendation {
  /** Recommended action type */
  action: WhoamiRecommendationAction;
  /** Human-readable message explaining the recommendation */
  message: string;
  /** URL to take action (e.g., token creation page) */
  url?: string;
  /** Priority of this recommendation */
  priority: 'high' | 'medium' | 'low';
}

/**
 * Current context information for whoami response
 */
export interface WhoamiContextInfo {
  /** Currently active preset name */
  activePreset: string | null;
  /** Current scope restriction */
  scope: RuntimeScope | null;
}

/**
 * Safe diagnostic for the current account lookup, without provider text or credentials.
 */
export interface WhoamiLookupError {
  kind: 'tls' | 'dns' | 'timeout' | 'network' | 'http';
  /** Known transport error code, when available. */
  code?: string;
  /** HTTP status when GitLab answered but the lookup failed. */
  status?: number;
  message: string;
  /** Guidance for repairing the connection. */
  hint?: string;
}

/**
 * Complete whoami result containing all introspection data
 */
export interface WhoamiResult {
  /** Current user identity (null if token invalid or user info inaccessible) */
  user: WhoamiUserInfo | null;
  /**
   * How the user lookup ended: `rejected` when GitLab refused the credentials (401/403),
   * `failed` when it did not answer usefully (unreachable, timeout, server error).
   */
  userLookup: 'ok' | 'rejected' | 'failed';
  /** Present only when the current user lookup failed or was rejected. */
  userLookupError?: WhoamiLookupError;
  /** Token information (null if detection failed) */
  token: WhoamiTokenInfo | null;
  /** Server configuration */
  server: WhoamiServerInfo;
  /** Tool capabilities and filtering statistics */
  capabilities: WhoamiCapabilities;
  /** Current runtime context */
  context: WhoamiContextInfo;
  /** Warning messages about current state */
  warnings: string[];
  /** Actionable recommendations for improving access */
  recommendations: WhoamiRecommendation[];
  /**
   * True if token scopes were refreshed and tool availability changed.
   * When true, the available tools list has been updated - new tools may now be accessible.
   * The MCP server automatically sends a tools/list_changed notification to the client.
   */
  scopesRefreshed: boolean;
}
