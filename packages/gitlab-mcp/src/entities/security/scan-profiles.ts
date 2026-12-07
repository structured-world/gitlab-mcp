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
import { encodeApiSegment } from '../../utils/api-path';
import { graphqlSupports } from '../instance-version';
import type { ManageScanProfileInput } from './schema';

type AttachInput = Extract<ManageScanProfileInput, { action: 'attach' }>;
type StoredProfile = ScanProfileNode & { id: string };

/** The project's path: GraphQL finds projects by path, the caller may name one by ID. */
async function projectPath(projectId: string): Promise<string> {
  if (!/^\d+$/.test(projectId)) return projectId;
  const project = await gitlab.get<{ path_with_namespace?: unknown } | undefined>(
    `projects/${encodeApiSegment(projectId)}`,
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

/** Run a write; a request GitLab did not run (errors without data) is a refusal. */
async function write(
  run: () => Promise<{ errors: string[] } | null | undefined>,
): Promise<string[]> {
  try {
    const payload = await run();
    return payload?.errors ?? ['GitLab returned no result for the change'];
  } catch (error) {
    if (error instanceof GraphQLResponseError && error.data == null) throw error;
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
  if (graphqlSupports('SecurityScanProfileAttachInput', 'mode')) {
    // SET drops the project's other profiles of the type; APPEND keeps them.
    const mode = input.replace_existing ? 'SET' : 'APPEND';
    problems.push(
      ...(await write(async () => {
        const result = await client.request(ATTACH_SCAN_PROFILE, {
          profile: profileId,
          project: project.id,
          mode,
        });
        return result.securityScanProfileAttach;
      })),
    );
  } else {
    // Without a mode the mutation only adds; replacement detaches the others after the new
    // profile is in place, so a failure leaves both attached rather than none.
    if (!alreadyAttached) {
      problems.push(
        ...(await write(async () => {
          const result = await client.request(ATTACH_SCAN_PROFILE_WITHOUT_MODE, {
            profile: profileId,
            project: project.id,
          });
          return result.securityScanProfileAttach;
        })),
      );
    }
    if (replacing && problems.length === 0) {
      for (const other of others) {
        problems.push(
          ...(await write(async () => {
            const result = await client.request(DETACH_SCAN_PROFILE, {
              profile: other.id,
              project: project.id,
            });
            return result.securityScanProfileDetach;
          })),
        );
      }
    }
  }

  const after = (await client.request(PROJECT_SCAN_PROFILES, { project: path })).project
    ?.securityScanProfiles;
  if (!after?.some(isTarget)) {
    const reason = problems.length > 0 ? ' (' + problems.join('; ') + ')' : '';
    throw new Error(
      `GitLab did not attach the ${profile.name} profile to ${project.path}${reason}`,
    );
  }
  const remaining = after.filter((p) => p.scanType === scanType && !isTarget(p));
  const removed = others.filter((p) => !remaining.some((r) => r.id === p.id));
  return {
    project,
    profile: describe(profile),
    changed: true,
    removed: removed.map(describe),
    kept: remaining.map(describe),
    profiles: after.map(describe),
    ...(problems.length > 0 && { warnings: problems }),
    ...(input.replace_existing &&
      remaining.length > 0 && {
        partial: true,
        message:
          'The profile was attached, but some profiles of the same scan type remain attached',
      }),
  };
}
