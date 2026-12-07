import { GraphQLResponseError, type GraphQLClient } from '../../graphql/client';
import {
  ATTACH_SCAN_PROFILE,
  ATTACH_SCAN_PROFILE_WITHOUT_MODE,
  DETACH_SCAN_PROFILE,
  PROJECT_SCAN_PROFILES,
  SCAN_PROFILE_STATE,
  type ScanProfileNode,
} from '../../graphql/scanProfiles';
import { gitlab } from '../../utils/gitlab-api';
import { canonicalProjectPath, encodeApiSegment } from '../../utils/api-path';
import { graphqlConfirms, graphqlSupports } from '../instance-version';
import type { ManageScanProfileInput } from './schema';

type AttachInput = Extract<ManageScanProfileInput, { action: 'attach' }>;
type StoredProfile = ScanProfileNode & { id: string };

/**
 * The project's path: GraphQL finds projects by path, the caller may name one by ID or by
 * its URL-encoded path.
 */
async function projectPath(projectId: string): Promise<string> {
  const id = canonicalProjectPath(projectId);
  if (!/^\d+$/.test(id)) return id;
  const project = await gitlab.get<{ path_with_namespace?: unknown } | undefined>(
    `projects/${encodeApiSegment(id)}`,
  );
  if (typeof project?.path_with_namespace !== 'string') {
    throw new Error(`Project "${projectId}" not found or not accessible`);
  }
  return project.path_with_namespace;
}

const describe = (profile: ScanProfileNode) => ({
  id: profile.id,
  name: profile.name,
  scan_type: profile.scanType.toLowerCase(),
});

const isRefusal = (error: unknown): error is GraphQLResponseError =>
  error instanceof GraphQLResponseError && error.data == null;

/** A refusal of the attach because the schema has no `mode` argument. */
const refusesMode = (error: unknown) =>
  isRefusal(error) && error.messages.some((message) => /\bmode\b/.test(message));

/**
 * Run a write. A request GitLab did not run (errors without data) is a refusal and is thrown
 * while nothing has been written yet; after an earlier write it is reported with the rest,
 * since the project has already changed and the read-back shows how.
 */
async function write(
  run: () => Promise<{ errors: string[] } | null | undefined>,
  afterEarlierWrite: boolean,
): Promise<string[]> {
  try {
    const payload = await run();
    return payload?.errors ?? ['GitLab returned no result for the change'];
  } catch (error) {
    if (isRefusal(error) && !afterEarlierWrite) throw error;
    // The outcome is unknown: the profiles are read back and reported as they are.
    return [error instanceof Error ? error.message : String(error)];
  }
}

/**
 * Attach GitLab's default profile of a scan type to one project. Other profiles of that
 * type stay attached unless replacement is asked for. The result is read back from the
 * project, so it reports what GitLab holds rather than what was requested.
 */
export async function attachScanProfile(client: GraphQLClient, input: AttachInput) {
  const path = await projectPath(input.project_id);
  // Profiles belong to the top-level group, which is the first segment of the path.
  const state = await client.request(SCAN_PROFILE_STATE, {
    project: path,
    group: path.split('/')[0],
  });
  if (!state.project) throw new Error(`Project "${input.project_id}" not found or not accessible`);
  const attached = state.project.securityScanProfiles;
  const available = state.group?.availableSecurityScanProfiles;
  if (attached == null || available == null) {
    throw new Error(
      'Security scan profiles are not available for this project: they need GitLab Ultimate and a project in a group. Nothing was changed',
    );
  }

  const scanType = input.scan_type.toUpperCase();
  const profile = available.find(
    (p): p is StoredProfile => p.gitlabRecommended && p.scanType === scanType && p.id !== null,
  );
  if (!profile) {
    const offered = available.map((p) => `${p.name} (${p.scanType.toLowerCase()})`).join(', ');
    const listing = offered ? '; available: ' + offered : '';
    throw new Error(
      `GitLab offers no default ${input.scan_type} scan profile for this project${listing}. Nothing was changed`,
    );
  }
  const profileId = profile.id;
  // A default profile is stored when first attached, so it may be listed under another ID.
  const isTarget = (p: ScanProfileNode) =>
    p.id === profileId || (p.gitlabRecommended && p.scanType === scanType);
  // Attached profiles are stored ones, which always have an ID.
  const others = attached.filter(
    (p): p is StoredProfile => p.id !== null && p.scanType === scanType && !isTarget(p),
  );
  const alreadyAttached = attached.some(isTarget);
  const replacing = input.replace_existing && others.length > 0;

  const project = { id: state.project.id, path: state.project.fullPath };
  if (alreadyAttached && !replacing) {
    return {
      project,
      profile: describe(profile),
      changed: false,
      kept: others.map(describe),
      profiles: attached.map(describe),
    };
  }

  const problems: string[] = [];
  // Without a known schema the mode is tried first: sent without one, GitLab 19.x would use
  // its default SET and silently replace. Only a schema lacking the mode (18.9-18.11, where
  // attach only adds) takes the request without it.
  const modeConfirmed = graphqlConfirms('SecurityScanProfileAttachInput', 'mode');
  let withMode = modeConfirmed || graphqlSupports('SecurityScanProfileAttachInput', 'mode');
  if (withMode) {
    // SET drops the project's other profiles of the type; APPEND keeps them.
    const mode = input.replace_existing ? 'SET' : 'APPEND';
    try {
      problems.push(
        ...(await write(async () => {
          const result = await client.request(ATTACH_SCAN_PROFILE, {
            profile: profileId,
            project: project.id,
            mode,
          });
          return result.securityScanProfileAttach;
        }, false)),
      );
    } catch (error) {
      if (modeConfirmed || !refusesMode(error)) throw error;
      withMode = false;
    }
  }
  if (!withMode) {
    // Without a mode the mutation only adds; replacement detaches the others after the new
    // profile is in place, so a failure leaves both attached rather than none.
    let wrote = false;
    if (!alreadyAttached) {
      problems.push(
        ...(await write(async () => {
          const result = await client.request(ATTACH_SCAN_PROFILE_WITHOUT_MODE, {
            profile: profileId,
            project: project.id,
          });
          return result.securityScanProfileAttach;
        }, wrote)),
      );
      wrote = problems.length === 0;
    }
    if (replacing && problems.length === 0) {
      for (const other of others) {
        const detached = await write(async () => {
          const result = await client.request(DETACH_SCAN_PROFILE, {
            profile: other.id,
            project: project.id,
          });
          return result.securityScanProfileDetach;
        }, wrote);
        problems.push(...detached);
        wrote ||= detached.length === 0;
      }
    }
  }

  const after = (await client.request(PROJECT_SCAN_PROFILES, { project: path })).project
    ?.securityScanProfiles;
  const reason = problems.length > 0 ? ' (' + problems.join('; ') + ')' : '';
  // No profile list says nothing about the write: only a list without the profile shows that
  // it was not attached.
  if (after == null) {
    throw new Error(
      `GitLab did not confirm whether the ${profile.name} profile was attached to ${project.path}: it returned no profiles for the project afterwards. Check them before trying again${reason}`,
    );
  }
  if (!after.some(isTarget)) {
    throw new Error(
      `GitLab did not attach the ${profile.name} profile to ${project.path}${reason}`,
    );
  }
  const remaining = after.filter((p) => p.scanType === scanType && !isTarget(p));
  const removed = others.filter((p) => !remaining.some((r) => r.id === p.id));
  return {
    project,
    profile: describe(profile),
    // What the read-back shows changed, not what was requested.
    changed: !alreadyAttached || removed.length > 0,
    removed: removed.map(describe),
    kept: remaining.map(describe),
    profiles: after.map(describe),
    ...(problems.length > 0 && { warnings: problems }),
    ...(input.replace_existing &&
      remaining.length > 0 && {
        partial: true,
        message:
          'Replacement was asked for, but some profiles of the same scan type remain attached',
      }),
  };
}
