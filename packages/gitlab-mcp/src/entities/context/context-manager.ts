/**
 * Context Manager - the manage_context view of the caller's configuration
 *
 * Shows what the caller of the running tool call works with: the operator configuration
 * narrowed by the account's settings. A request carries no chat identity, so nothing is
 * changed per chat; the account settings are changed through the settings tools.
 */

import { GITLAB_BASE_URL, GITLAB_READ_ONLY_MODE } from '../../config';
import { logError } from '../../logger';
import { ProfileLoader } from '../../profiles/loader';
import { ScopeConfig } from '../../profiles/types';
import {
  currentCaller,
  getConfigurationService,
  resolveCaller,
  type Caller,
  type ResolvedConfiguration,
} from '../../configuration';
import { PresetInfo, RuntimeScope, SessionContext } from './types';

function isOAuthMode(): boolean {
  return process.env.OAUTH_ENABLED === 'true';
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

/** Convert a scope configuration to the runtime view shown to the caller. */
export function runtimeScopeOf(scope: ScopeConfig, detected: boolean): RuntimeScope {
  if (scope.project) {
    return { type: 'project', path: scope.project, includeSubgroups: false, detected };
  }
  if (scope.group ?? scope.namespace) {
    return {
      type: 'group',
      path: (scope.group ?? scope.namespace) as string,
      includeSubgroups: scope.includeSubgroups !== false,
      detected,
    };
  }
  if (scope.projects && scope.projects.length > 0) {
    return {
      type: 'project',
      path: scope.projects[0],
      additionalPaths: scope.projects.length > 1 ? scope.projects.slice(1) : undefined,
      includeSubgroups: false,
      detected,
    };
  }
  if (scope.groups && scope.groups.length > 0) {
    return {
      type: 'group',
      path: scope.groups[0],
      additionalPaths: scope.groups.length > 1 ? scope.groups.slice(1) : undefined,
      includeSubgroups: scope.includeSubgroups !== false,
      detected,
    };
  }
  logError('Invalid scope configuration: no usable scope fields found', { scope });
  throw new Error(
    'Invalid scope configuration: expected project, group, namespace, projects, or groups to be defined',
  );
}

export class ContextManager {
  private static instance: ContextManager | null = null;

  private readonly profileLoader = new ProfileLoader();

  static getInstance(): ContextManager {
    ContextManager.instance ??= new ContextManager();
    return ContextManager.instance;
  }

  /** Reset the singleton instance (for testing) */
  static resetInstance(): void {
    ContextManager.instance = null;
  }

  /** The caller of the running tool call; the server's own token outside one. */
  private caller(): Caller {
    return currentCaller() ?? resolveCaller(undefined, GITLAB_BASE_URL);
  }

  private contextOf(caller: Caller, resolved: ResolvedConfiguration): SessionContext {
    const scope = resolved.policy.scope;
    return {
      host: hostOf(caller.instanceUrl),
      apiUrl: caller.instanceUrl,
      readOnly: GITLAB_READ_ONLY_MODE || resolved.policy.readOnly,
      oauthMode: isOAuthMode(),
      presetName: resolved.policy.presetName,
      disabledToolGroups: [...resolved.policy.disabledGroups].sort((a, b) => a.localeCompare(b)),
      scope: scope ? runtimeScopeOf(scope, resolved.account.scope !== undefined) : undefined,
    };
  }

  /** The caller's current context: operator settings narrowed by the account. */
  async getContext(): Promise<SessionContext> {
    const caller = this.caller();
    return this.contextOf(caller, await getConfigurationService().resolve(caller));
  }

  async listPresets(): Promise<PresetInfo[]> {
    const profiles = await this.profileLoader.listProfiles();
    return profiles
      .filter((p) => p.isPreset)
      .map((p) => ({
        name: p.name,
        description: p.description,
        readOnly: p.readOnly,
        isBuiltIn: p.isBuiltIn,
      }));
  }
}

export function getContextManager(): ContextManager {
  return ContextManager.getInstance();
}
