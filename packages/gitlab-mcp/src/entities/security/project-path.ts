import { gitlab } from '../../utils/gitlab-api';
import { canonicalProjectPath, encodeApiSegment } from '../../utils/api-path';

/**
 * The project's path: GraphQL finds projects by path, the caller may name one by ID or by
 * its URL-encoded path.
 */
export async function projectPath(projectId: string): Promise<string> {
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
