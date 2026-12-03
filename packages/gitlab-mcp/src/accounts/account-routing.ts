/**
 * The account a tool call runs as when it names none in its `account` argument: the
 * request's own account, unless the call targets a project or group that the working scope
 * of exactly one other account of the same authorization contains.
 */

import { getConfigurationService } from '../configuration';
import {
  argumentTargets,
  type NumericTargetKind,
  type ScopeEnforcer,
} from '../profiles/scope-enforcer';
import { AccountUnavailableError, routableAccounts } from './chat-accounts';

/**
 * Whether the scope contains every target, read as the scope check reads it: `namespace`
 * and its kin name a project or a group. Checked without the enforcer's violation logs: a
 * target outside another account's scope is the expected answer here, not an attempt.
 */
function containsAll(
  enforcer: ScopeEnforcer,
  targets: ReadonlyArray<{ id: string; kind: NumericTargetKind }>,
): boolean {
  return targets.every(({ id, kind }) => contains(enforcer, id, kind));
}

function contains(enforcer: ScopeEnforcer, id: string, kind: NumericTargetKind): boolean {
  switch (kind) {
    case 'project':
      return enforcer.isAllowed(id);
    case 'group':
      return enforcer.isGroupAllowed(id);
    default:
      return enforcer.isGroupAllowed(id) || enforcer.isAllowed(id);
  }
}

/** Id of the other account the call belongs to, or undefined for the request's own one. */
export async function routedAccount(args: Record<string, unknown>): Promise<string | undefined> {
  const targets = argumentTargets(args);
  // Nothing to route by; a numeric id is a path only after a GitLab lookup on some account.
  if (targets.length === 0 || targets.some(({ id }) => /^\d+$/.test(id))) return undefined;
  let accounts;
  try {
    accounts = await routableAccounts();
  } catch (error: unknown) {
    // A request that is not signed in has only its own account; the call reports that itself.
    if (error instanceof AccountUnavailableError) return undefined;
    throw error;
  }
  if (accounts.length < 2) return undefined;
  const service = getConfigurationService();
  const contains = await Promise.all(
    accounts.map(async (account) => {
      const { policy } = await service.resolveAccount(account.settingsKey);
      return policy.scopeEnforcer !== undefined && containsAll(policy.scopeEnforcer, targets);
    }),
  );
  const matching = accounts.filter((_, index) => contains[index]);
  return matching.length === 1 && !matching[0].primary ? matching[0].id : undefined;
}
