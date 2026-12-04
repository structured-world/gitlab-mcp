import * as z from 'zod';
import { gitlab } from '../../utils/gitlab-api';
import { normalizeProjectId } from '../../utils/projectIdentifier';
import { parseGitLabApiError } from '../../utils/error-handler';
import {
  applyEdits,
  DIFF_MAX_BYTES,
  EDIT_MAX_FILE_BYTES,
  EditError,
  EditTooLargeError,
  isLfsPointer,
  type EditResult,
  type TextEdit,
} from './edit';
import { FileTooLargeError, readRepositoryFile } from './read';

/** The edit action's arguments, as the tool schema validated them. */
export interface EditFileInput {
  project_id: string;
  file_path: string;
  branch: string;
  commit_message: string;
  edits: TextEdit[];
  expected_last_commit_id?: string;
  dry_run?: boolean;
  start_branch?: string;
  author_email?: string;
  author_name?: string;
}

/** One file an in-place edit reads and rewrites, and how its refusals are phrased. */
export interface EditTarget {
  action: 'edit' | 'patch';
  project_id: string;
  file_path: string;
}

/** A file read for an in-place edit: its text and the version the write is conditioned on. */
export interface EditableFile {
  text: string;
  blob_id: string | null;
  last_commit_id: string;
}

/** GitLab refuses a file update whose last commit moved since this one (Files::MultiService). */
export const FILE_CHANGED = 'The file has changed since you started editing it';

export const CommitSchema = z.looseObject({ id: z.string() });
const CommitListSchema = z.array(z.looseObject({ id: z.string() }));

/** A refusal of an edit for a reason the caller can act on, as opposed to a failed request. */
export class EditRefusal extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EditRefusal';
  }
}

/** A refusal of the edit, phrased for the caller; a patch names the file it is about. */
export function refuse(target: EditTarget, reason: string): EditRefusal {
  const where = target.action === 'patch' ? `: ${target.file_path}` : '';
  return new EditRefusal(`manage_files ${target.action}${where}: ${reason}`);
}

/** Where an edit reads its files and which start branch its commit names. */
export interface EditBase {
  ref: string;
  start_branch?: string;
}

/**
 * The commit's actual base. GitLab commits onto `branch` when it exists and refuses a different
 * start_branch for it (Commits::CreateService#validate_branch_existence!), so start_branch
 * only seeds a new branch: the files are read where the commit will apply.
 */
export async function resolveEditBase(
  projectId: string,
  branch: string,
  startBranch: string | undefined,
): Promise<EditBase> {
  if (startBranch === undefined || startBranch === branch) return { ref: branch };
  if (await branchExists(projectId, branch)) return { ref: branch };
  return { ref: startBranch, start_branch: startBranch };
}

/** Whether a branch exists in the project. */
export async function branchExists(projectId: string, branch: string): Promise<boolean> {
  try {
    await gitlab.get(
      `projects/${normalizeProjectId(projectId)}/repository/branches/${encodeURIComponent(branch)}`,
    );
    return true;
  } catch (error) {
    const parsed = error instanceof Error ? parseGitLabApiError(error.message) : null;
    if (parsed?.status === 404 && /branch not found/i.test(parsed.message)) return false;
    throw error;
  }
}

function conflict(target: EditTarget, current: string): Error {
  return refuse(
    target,
    `the file changed since it was read; its last_commit_id is now ${current}. Read it again with browse_files content and redo the edit`,
  );
}

/** The file read for an edit at `ref`, or why it cannot be edited in place. */
export async function readEditable(target: EditTarget, ref: string): Promise<EditableFile> {
  let read;
  try {
    read = await readRepositoryFile(target.project_id, target.file_path, ref, EDIT_MAX_FILE_BYTES);
  } catch (error) {
    if (error instanceof FileTooLargeError)
      throw refuse(target, `${error.message}; replace the file with action single`);
    const parsed = error instanceof Error ? parseGitLabApiError(error.message) : null;
    if (parsed?.status === 404 && /file not found/i.test(parsed.message)) {
      // A patch refusal already starts with the path.
      const subject =
        target.action === 'patch' ? 'not a file' : `${target.file_path} is not a file`;
      throw refuse(
        target,
        `${subject} at ${ref}; ${target.action} changes existing files, create one with action single`,
      );
    }
    throw error;
  }
  let text: string;
  try {
    // Encoding Standard, TextDecoder: fatal mode rejects malformed UTF-8, and ignoreBOM keeps
    // a byte order mark in the text so writing it back leaves the file's bytes as they were.
    // https://encoding.spec.whatwg.org/#interface-textdecoder
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(read.bytes);
  } catch {
    throw refuse(target, 'the file is not valid UTF-8 text; replace it with action single');
  }
  if (isLfsPointer(text))
    throw refuse(target, 'the file is stored in Git LFS; edit cannot change LFS objects');
  if (read.last_commit_id === null)
    throw refuse(
      target,
      'GitLab did not report the last commit of the file, so a conflict cannot be detected',
    );
  return { text, blob_id: read.blob_id, last_commit_id: read.last_commit_id };
}

/**
 * Whether the caller's version is the one just read. A different commit id still names it
 * when the file did not change between the two (GitLab compares the last commit of the path
 * at each); an id GitLab does not know is refused, as GitLab itself would skip the check.
 */
export async function assertExpectedVersion(
  target: EditTarget,
  expected: string | undefined,
  current: string,
): Promise<void> {
  if (expected === undefined || expected === current) return;
  let last: string | undefined = undefined;
  try {
    const commits = CommitListSchema.safeParse(
      await gitlab.get(`projects/${normalizeProjectId(target.project_id)}/repository/commits`, {
        query: { ref_name: expected, path: target.file_path, per_page: 1 },
      }),
    );
    last = commits.success ? commits.data[0]?.id : undefined;
  } catch (error) {
    // GitLab answers an unknown ref with 404 (or 400 for a malformed one); anything else is
    // a failure of the lookup itself, not evidence about the file.
    const status = error instanceof Error ? parseGitLabApiError(error.message)?.status : undefined;
    if (status !== 404 && status !== 400) throw error;
  }
  if (last !== current) throw conflict(target, current);
}

/** The edits applied to a file's text, or the refusal of the first that does not apply. */
export function applyFileEdits(
  target: EditTarget,
  text: string,
  edits: readonly TextEdit[],
  diffLimit: number = DIFF_MAX_BYTES,
): EditResult {
  try {
    return applyEdits(target.file_path, text, edits, diffLimit);
  } catch (error) {
    if (error instanceof EditError) throw refuse(target, `${error.message}; nothing was committed`);
    if (error instanceof EditTooLargeError)
      throw refuse(target, `${error.message}; replace it with action single`);
    throw error;
  }
}

/**
 * Edit an existing text file by replacing exact fragments, committed with the last commit the
 * file was read at, so GitLab refuses the write if the file changed between read and write.
 */
export async function editRepositoryFile(input: EditFileInput) {
  const target: EditTarget = {
    action: 'edit',
    project_id: input.project_id,
    file_path: input.file_path,
  };
  const base = await resolveEditBase(input.project_id, input.branch, input.start_branch);
  const file = await readEditable(target, base.ref);
  await assertExpectedVersion(target, input.expected_last_commit_id, file.last_commit_id);
  const edited = applyFileEdits(target, file.text, input.edits);

  const summary = {
    file_path: input.file_path,
    branch: input.branch,
    replacements: edited.replacements,
    diff: edited.diff,
    ...(edited.diff_truncated && { diff_truncated: true }),
  };
  if (input.dry_run)
    return {
      ...summary,
      dry_run: true,
      blob_id: file.blob_id,
      last_commit_id: file.last_commit_id,
    };

  let response: unknown;
  try {
    response = await gitlab.post(
      `projects/${normalizeProjectId(input.project_id)}/repository/commits`,
      {
        body: {
          branch: input.branch,
          commit_message: input.commit_message,
          ...(base.start_branch && { start_branch: base.start_branch }),
          ...(input.author_email && { author_email: input.author_email }),
          ...(input.author_name && { author_name: input.author_name }),
          stats: false,
          actions: [
            {
              action: 'update',
              file_path: input.file_path,
              content: edited.text,
              encoding: 'text',
              // The version read above, never the caller's: GitLab skips the check for an id
              // it does not know, so only a known id makes the write conditional.
              last_commit_id: file.last_commit_id,
            },
          ],
        },
        contentType: 'json',
      },
    );
  } catch (error) {
    if (error instanceof Error && error.message.includes(FILE_CHANGED))
      throw refuse(
        target,
        'the file changed between reading and writing it, and GitLab refused the update. Read it again with browse_files content and redo the edit',
      );
    throw error;
  }
  const commit = CommitSchema.safeParse(response);
  if (!commit.success) throw new Error('GitLab API error: unexpected commit response');
  // The commit changed the file, so it is the file's new last commit.
  return { ...summary, commit_id: commit.data.id, last_commit_id: commit.data.id };
}
