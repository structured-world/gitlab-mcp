/**
 * The account's own rights in a project, read from GitLab's `userPermissions` (custom roles
 * included), used to leave out of the tool list the actions the account cannot perform
 * anywhere in its working scope, and to refuse a call GitLab would refuse, naming the right.
 *
 * An action is mapped only where the REST endpoint our handler calls authorizes exactly that
 * ability, unchanged from GitLab 16.0 to 18.11 (`lib/api/*.rb`). Abilities GitLab widened
 * through custom roles or exceptions are left unmapped: committing files is allowed without
 * `push_code` on a fork branch that permits edits from the target's maintainers
 * (`Gitlab::UserAccess#can_push_to_branch?`), and protected refs moved to dedicated custom
 * abilities. Anything unknown (a numeric id, a group, a failed read) refuses nothing.
 */

import { gql } from 'graphql-tag';
import { z } from 'zod';
import { logWarn } from '../logger';
import { ConnectionManager } from '../services/ConnectionManager';
import { getGitLabBaseUrl } from '../utils/gitlab-base-url';
import { normalizeInstanceUrl } from '../utils/url';
import { mapBounded } from '../utils/bounded-map';
import { currentCaller, type Caller } from './caller';
import type { EffectivePolicy } from './policy';

/** `ProjectPermissions` fields this server maps; every one exists since GitLab 16.0. */
const PERMISSIONS = [
  'pushCode',
  'createWiki',
  'adminWiki',
  'createPipeline',
  'createSnippet',
  'createMergeRequestFrom',
  'forkProject',
  'removeProject',
  'archiveProject',
  'changeNamespace',
] as const;
export type ProjectPermission = (typeof PERMISSIONS)[number];

interface ActionPermission {
  permission: ProjectPermission;
  /** The argument naming the project the endpoint authorizes against. */
  target: string;
  /**
   * Whether only some calls of the action need the right (the rest reach no project, or
   * another endpoint): such an action is never left out of the list.
   */
  partial?: true;
  /** Whether a call of the action needs the right; every call when absent. */
  applies?: (args: Record<string, unknown>) => boolean;
}

/** Tool -> action -> the right GitLab checks for it, with the REST endpoint that checks it. */
const ACTION_PERMISSIONS: Readonly<Record<string, Readonly<Record<string, ActionPermission>>>> = {
  // lib/api/branches.rb: create and delete call authorize_push_project (push_code).
  manage_ref: {
    create_branch: { permission: 'pushCode', target: 'project_id' },
    delete_branch: { permission: 'pushCode', target: 'project_id' },
  },
  // lib/api/wikis.rb: create and update authorize create_wiki, delete admin_wiki. A group
  // namespace reads as unknown, so only project wikis are checked.
  manage_wiki: {
    create: { permission: 'createWiki', target: 'namespace', partial: true },
    update: { permission: 'createWiki', target: 'namespace', partial: true },
    delete: { permission: 'adminWiki', target: 'namespace', partial: true },
  },
  // lib/api/ci/pipelines.rb: create_pipeline; a merge request pipeline is another endpoint.
  manage_pipeline: {
    create: {
      permission: 'createPipeline',
      target: 'project_id',
      partial: true,
      applies: (args) => args.merge_request_iid === undefined,
    },
  },
  // lib/api/project_snippets.rb: create_snippet; a personal snippet names no project.
  manage_snippet: {
    create: { permission: 'createSnippet', target: 'project_id', partial: true },
  },
  // lib/api/merge_requests.rb: create_merge_request_from on the source project.
  manage_merge_request: {
    create: { permission: 'createMergeRequestFrom', target: 'project_id' },
  },
  // lib/api/projects.rb: fork_project on the source, remove_project, archive_project for
  // both archive and unarchive, change_namespace for transfer.
  manage_project: {
    fork: { permission: 'forkProject', target: 'project_id' },
    delete: { permission: 'removeProject', target: 'project_id' },
    archive: { permission: 'archiveProject', target: 'project_id' },
    unarchive: { permission: 'archiveProject', target: 'project_id' },
    transfer: { permission: 'changeNamespace', target: 'project_id' },
  },
};

type Permissions = Readonly<Partial<Record<ProjectPermission, boolean>>>;

/** GitLab's answer; anything else reads as rights unknown, which refuses nothing. */
const PermissionsResponseSchema = z.object({
  project: z
    .object({
      userPermissions: z
        .object(
          Object.fromEntries(PERMISSIONS.map((name) => [name, z.boolean().optional()])) as Record<
            ProjectPermission,
            z.ZodOptional<z.ZodBoolean>
          >,
        )
        .nullable(),
    })
    .nullable(),
});

const PERMISSIONS_QUERY = gql`
  query ProjectUserPermissions($path: ID!) {
    project(fullPath: $path) {
      userPermissions { ${PERMISSIONS.join(' ')} }
    }
  }
`;

const RESPONSE_BYTES = 16 * 1024;
/** Rights change when a role does; a minute keeps a listing and its calls consistent. */
const CACHE_TTL_MS = 60 * 1000;
const CACHE_CAPACITY = 1024;
const cache = new Map<string, { at: number; read: Promise<Permissions | null> }>();

export function clearProjectPermissionCache(): void {
  cache.clear();
}

async function fetchPermissions(path: string): Promise<Permissions | null> {
  try {
    const result = await ConnectionManager.getInstance()
      .getClient(getGitLabBaseUrl())
      .request<unknown>(PERMISSIONS_QUERY, { path }, undefined, RESPONSE_BYTES);
    const parsed = PermissionsResponseSchema.safeParse(result);
    if (!parsed.success) {
      logWarn('Project permissions answer has an unexpected shape');
      return null;
    }
    return parsed.data.project?.userPermissions ?? null;
  } catch {
    // Provider bodies can carry secrets; the reason is not needed to decide nothing.
    logWarn('Project permissions could not be read');
    return null;
  }
}

/** The account's rights in the project, or null when GitLab does not show them. */
export function readPermissions(caller: Caller, path: string): Promise<Permissions | null> {
  const key = JSON.stringify([normalizeInstanceUrl(caller.instanceUrl), caller.accountKey, path]);
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && now - hit.at <= CACHE_TTL_MS) return hit.read;
  cache.delete(key);
  const read = fetchPermissions(path);
  cache.set(key, { at: now, read });
  if (cache.size > CACHE_CAPACITY) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  return read;
}

/** A project path the GraphQL `fullPath` argument accepts; numeric ids are not. */
function projectPath(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const path = withoutEdgeSlashes(value.trim());
  return path.length > 0 && !/^\d+$/.test(path) && path.includes('/') ? path : undefined;
}

/** The path without leading and trailing slashes, in one linear pass over each end. */
function withoutEdgeSlashes(path: string): string {
  let start = 0;
  let end = path.length;
  while (start < end && path[start] === '/') start++;
  while (end > start && path[end - 1] === '/') end--;
  return path.slice(start, end);
}

/**
 * The policy for the tool list with the actions left out that the account may not perform
 * in any project of its working scope. Only a scope made of projects is read: a group or a
 * namespace holds projects the list cannot enumerate, and no scope means all of GitLab.
 */
export async function withPermissionLimits(
  policy: EffectivePolicy,
  caller: Caller,
): Promise<EffectivePolicy> {
  const scope = policy.scope;
  if (!scope || scope.group || scope.namespace || (scope.groups?.length ?? 0) > 0) return policy;
  const projects = [scope.project, ...(scope.projects ?? [])].filter(
    (project) => project !== undefined,
  );
  const paths = projects.map(projectPath).filter((path) => path !== undefined);
  // A project known only by its id may grant what the others lack.
  if (paths.length === 0 || paths.length !== projects.length) return policy;
  const rights = await mapBounded(paths, 5, (path) => readPermissions(caller, path));
  const denied = new Map<string, Set<string>>();
  for (const [tool, actions] of Object.entries(ACTION_PERMISSIONS))
    for (const [action, { permission, partial }] of Object.entries(actions))
      if (!partial && rights.every((granted) => granted?.[permission] === false)) {
        const forTool = denied.get(tool) ?? new Set(policy.deniedActions.get(tool));
        forTool.add(action);
        denied.set(tool, forTool);
      }
  if (denied.size === 0) return policy;
  return { ...policy, deniedActions: new Map([...policy.deniedActions, ...denied]) };
}

/** A call GitLab would refuse for lack of a right: its action and the reason to report. */
export interface PermissionRefusal {
  action: string;
  message: string;
}

/** Why GitLab would refuse the call for lack of a right, or null when it would not. */
export async function permissionRejection(
  tool: string,
  args: Record<string, unknown>,
): Promise<PermissionRefusal | null> {
  const action = args.action;
  if (typeof action !== 'string') return null;
  const entry = ACTION_PERMISSIONS[tool]?.[action];
  if (!entry || (entry.applies && !entry.applies(args))) return null;
  const path = projectPath(args[entry.target]);
  const caller = currentCaller();
  if (path === undefined || caller === undefined) return null;
  const rights = await readPermissions(caller, path);
  if (rights?.[entry.permission] !== false) return null;
  return {
    action,
    message:
      `'${tool} ${action}' needs the ${entry.permission} permission in project "${path}", ` +
      `which ${caller.accountLabel} does not have there.`,
  };
}
