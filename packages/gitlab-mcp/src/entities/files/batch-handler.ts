import * as z from 'zod';
import { gitlab } from '../../utils/gitlab-api';
import { normalizeProjectId } from '../../utils/projectIdentifier';
import { parseGitLabApiError } from '../../utils/error-handler';
import { branchExists, resolveEditBase } from './edit-handler';

/** The batch action's arguments, as the tool schema validated them. */
export interface BatchFilesInput {
  project_id: string;
  branch: string;
  commit_message: string;
  files: Array<{
    file_path: string;
    content: string;
    encoding?: 'text' | 'base64';
    execute_filemode?: boolean;
  }>;
  overwrite?: boolean;
  start_branch?: string;
  start_sha?: string;
  start_project?: string;
  author_email?: string;
  author_name?: string;
}

const ProjectRefSchema = z.looseObject({ id: z.number(), path_with_namespace: z.string() });
const ProjectSchema = ProjectRefSchema.extend({
  forked_from_project: ProjectRefSchema.nullish(),
});
type ProjectRef = z.infer<typeof ProjectRefSchema>;

function refuse(reason: string): Error {
  return new Error(`manage_files batch: ${reason}`);
}

/** Whether a project ID or path names this project; paths compare case-insensitively. */
function names(value: string, project: ProjectRef): boolean {
  const decoded = decodeURIComponent(value);
  return (
    decoded === String(project.id) ||
    decoded.toLowerCase() === project.path_with_namespace.toLowerCase()
  );
}

/**
 * The project a new branch starts from, as GitLab will accept it: the project itself needs no
 * start_project, and another one must be the project this one was forked from
 * (API::Commits checks `forked_from?`). An unrelated project is refused before anything is read.
 */
async function resolveStartProject(input: BatchFilesInput): Promise<number | undefined> {
  if (input.start_project === undefined) return undefined;
  const project = ProjectSchema.parse(
    await gitlab.get(`projects/${normalizeProjectId(input.project_id)}`),
  );
  if (names(input.start_project, project)) return undefined;
  const parent = project.forked_from_project;
  if (parent && names(input.start_project, parent)) return parent.id;
  throw refuse(
    `start_project ${input.start_project} is not the project ${project.path_with_namespace} was forked from; a new branch can start only from this project or its fork parent`,
  );
}

/**
 * Whether a file exists at `ref`. Only a 404 that names the file means it does not; any other
 * failure (a missing ref or project, a permission error) fails the whole batch.
 */
export async function fileExists(
  projectId: string,
  filePath: string,
  ref: string,
): Promise<boolean> {
  try {
    await gitlab.get(
      `projects/${normalizeProjectId(projectId)}/repository/files/${encodeURIComponent(filePath)}`,
      { query: { ref } },
    );
    return true;
  } catch (error: unknown) {
    if (!(error instanceof Error)) throw error;
    const parsed = parseGitLabApiError(error.message);
    if (parsed?.status !== 404) throw error;
    const message = parsed.message.toLowerCase();
    const isFileMissing =
      message.includes('file not found') ||
      message.includes('file does not exist') ||
      message.includes('no such file') ||
      (message.includes('not found') && message.includes('file'));
    if (!isFileMissing) throw error;
    return false;
  }
}

/** Where the commit starts and where the overwrite check reads the files it replaces. */
interface BatchBase {
  read_project: string;
  read_ref: string;
  start: Record<string, string | number>;
}

/**
 * The commit's actual base. A start_sha or start_project only seeds a new branch (GitLab
 * refuses either for an existing one), so the overwrite check reads that seed; otherwise the
 * files are read where the commit applies, the existing branch or its start_branch.
 */
async function resolveBatchBase(input: BatchFilesInput): Promise<BatchBase> {
  if (input.start_branch !== undefined && input.start_sha !== undefined)
    throw refuse('start_branch and start_sha are mutually exclusive');
  const startProject = await resolveStartProject(input);
  if (input.start_sha === undefined && startProject === undefined) {
    const base = await resolveEditBase(input.project_id, input.branch, input.start_branch);
    return {
      read_project: input.project_id,
      read_ref: base.ref,
      start: base.start_branch ? { start_branch: base.start_branch } : {},
    };
  }
  if (input.overwrite && (await branchExists(input.project_id, input.branch)))
    throw refuse(
      `branch ${input.branch} already exists; start_sha and start_project only start a new branch, so commit to it without them`,
    );
  return {
    read_project: startProject === undefined ? input.project_id : String(startProject),
    // GitLab starts from the seed project's branch of the same name when no start is given.
    read_ref: input.start_sha ?? input.start_branch ?? input.branch,
    start: {
      ...(input.start_sha !== undefined && { start_sha: input.start_sha }),
      ...(input.start_branch !== undefined && { start_branch: input.start_branch }),
      ...(startProject !== undefined && { start_project: startProject }),
    },
  };
}

/** Commit full contents of several files at once, creating or, with overwrite, updating them. */
export async function commitFileBatch(input: BatchFilesInput) {
  const base = await resolveBatchBase(input);
  // Parallel existence checks; the first failure that is not a missing file fails the batch.
  const exists = input.overwrite
    ? await Promise.all(
        input.files.map((file) => fileExists(base.read_project, file.file_path, base.read_ref)),
      )
    : input.files.map(() => false);
  const actions = input.files.map((file, i) => ({
    action: exists[i] ? 'update' : 'create',
    file_path: file.file_path,
    content: file.content,
    encoding: file.encoding ?? 'text',
    execute_filemode: file.execute_filemode ?? false,
  }));
  return gitlab.post(`projects/${normalizeProjectId(input.project_id)}/repository/commits`, {
    body: {
      branch: input.branch,
      commit_message: input.commit_message,
      actions,
      ...base.start,
      ...(input.author_email && { author_email: input.author_email }),
      ...(input.author_name && { author_name: input.author_name }),
    },
    contentType: 'json',
  });
}
