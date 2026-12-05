import { gitlab } from '../../utils/gitlab-api';
import { normalizeProjectId } from '../../utils/projectIdentifier';
import { DIFF_MAX_BYTES, type TextEdit } from './edit';
import {
  applyFileEdits,
  assertExpectedVersion,
  CommitSchema,
  EditRefusal,
  FILE_CHANGED,
  readEditable,
  resolveEditBase,
  type EditableFile,
  type EditTarget,
} from './edit-handler';

/** One file of a patch: its exact-fragment edits and the version the caller read. */
export interface PatchFileInput {
  file_path: string;
  edits: TextEdit[];
  expected_last_commit_id?: string;
}

/** The patch action's arguments, as the tool schema validated them. */
export interface PatchFilesInput {
  project_id: string;
  branch: string;
  commit_message: string;
  files: PatchFileInput[];
  dry_run?: boolean;
  start_branch?: string;
  author_email?: string;
  author_name?: string;
}

/** A file read at the base, checked against the caller's version and edited in memory. */
interface PatchedFile {
  file_path: string;
  read: EditableFile;
  text: string;
  replacements: number[];
  diff: string;
  diff_truncated: boolean;
}

/**
 * Throw when any file was refused: one refusal as it is, several in one error, so a caller
 * fixes every file in one round. A failed request (not a refusal) is thrown as the same
 * error, its message led by the refusals of the other files: its own line stays last, where
 * the error classification parses the GitLab status from, and its class, code and cause stay.
 */
function assertNoRefusals(outcomes: readonly PromiseSettledResult<unknown>[]): void {
  const failures = outcomes.flatMap((outcome) =>
    outcome.status === 'rejected' ? [outcome.reason as unknown] : [],
  );
  const refusals = failures.filter(
    (reason): reason is EditRefusal => reason instanceof EditRefusal,
  );
  const listed = refusals.map((refusal) => `- ${refusal.message}`).join('\n');
  const failed = failures.find((reason) => !(reason instanceof EditRefusal));
  if (failed !== undefined) {
    if (refusals.length === 0) throw failed;
    const count = refusals.length === 1 ? '1 file' : `${refusals.length} files`;
    const lead = `manage_files patch: nothing was committed; besides the failure below, ${count} cannot be patched:\n${listed}`;
    if (!(failed instanceof Error))
      throw new Error(`${lead}\n${String(failed)}`, { cause: failed });
    failed.message = `${lead}\n${failed.message}`;
    throw failed;
  }
  if (refusals.length === 1) throw refusals[0];
  if (refusals.length > 1)
    throw new EditRefusal(
      `manage_files patch: ${refusals.length} files cannot be patched, nothing was committed:\n${listed}`,
    );
}

/** The file GitLab names in its refusal of a moved file, or undefined when it names none. */
function changedPath(message: string): string | undefined {
  const at = message.indexOf(`${FILE_CHANGED}: `);
  if (at === -1) return undefined;
  const rest = message.slice(at + FILE_CHANGED.length + 2);
  // The path ends where GitLab's JSON message string does.
  return /^[^"\n]+/.exec(rest)?.[0];
}

/**
 * Edit several existing text files by exact fragments in one commit. Every file is read at the
 * commit's actual base, checked against the version the caller read and edited in memory before
 * anything is written; one refusal refuses the whole patch. The commit carries each file's last
 * commit, so GitLab refuses all of it if any file changed between read and write. Commits that
 * moved the branch without touching these files are kept, as GitLab applies onto its head.
 */
export async function patchRepositoryFiles(input: PatchFilesInput) {
  const seen = new Set<string>();
  for (const file of input.files) {
    if (seen.has(file.file_path))
      throw new EditRefusal(
        `manage_files patch: ${file.file_path} is listed more than once; put all its edits in one entry`,
      );
    seen.add(file.file_path);
  }

  const base = await resolveEditBase(input.project_id, input.branch, input.start_branch);
  const targets: EditTarget[] = input.files.map((file) => ({
    action: 'patch',
    project_id: input.project_id,
    file_path: file.file_path,
  }));
  const reads = await Promise.allSettled(
    input.files.map(async (file, i) => {
      const read = await readEditable(targets[i], base.ref);
      await assertExpectedVersion(targets[i], file.expected_last_commit_id, read.last_commit_id);
      return read;
    }),
  );
  // The preview budget is shared in request order: later files get what earlier ones left.
  // The edits of every file that was read are checked even when another one was refused.
  let budget = DIFF_MAX_BYTES;
  const edits = input.files.map((file, i): PromiseSettledResult<PatchedFile> => {
    const outcome = reads[i];
    if (outcome.status === 'rejected') return outcome;
    try {
      const read = outcome.value;
      const edited = applyFileEdits(targets[i], read.text, file.edits, budget);
      budget -= edited.diff_bytes;
      const patched: PatchedFile = {
        file_path: file.file_path,
        read,
        text: edited.text,
        replacements: edited.replacements,
        diff: edited.diff,
        diff_truncated: edited.diff_truncated,
      };
      return { status: 'fulfilled', value: patched };
    } catch (error) {
      return { status: 'rejected', reason: error };
    }
  });
  assertNoRefusals(edits);
  const patched = edits.map((outcome) => (outcome as PromiseFulfilledResult<PatchedFile>).value);

  const summary = (file: PatchedFile) => ({
    file_path: file.file_path,
    replacements: file.replacements,
    diff: file.diff,
    ...(file.diff_truncated && { diff_truncated: true }),
  });
  if (input.dry_run)
    return {
      branch: input.branch,
      dry_run: true,
      files: patched.map((file) => ({
        ...summary(file),
        blob_id: file.read.blob_id,
        last_commit_id: file.read.last_commit_id,
      })),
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
          actions: patched.map((file) => ({
            action: 'update',
            file_path: file.file_path,
            content: file.text,
            encoding: 'text',
            // The version read above, never the caller's: GitLab skips the check for an id
            // it does not know, so only a known id makes the write conditional. GitLab
            // compares it with the file's last commit on the branch head when it applies the
            // commit, not when we read, so a change to this file in between refuses it all.
            last_commit_id: file.read.last_commit_id,
          })),
        },
        contentType: 'json',
      },
    );
  } catch (error) {
    if (error instanceof Error && error.message.includes(FILE_CHANGED)) {
      const path = changedPath(error.message);
      throw new EditRefusal(
        `manage_files patch: ${path ?? 'a file'} changed between reading and writing it, and GitLab refused the commit, so nothing was committed. Read it again with browse_files content and redo the patch`,
      );
    }
    throw error;
  }
  const commit = CommitSchema.safeParse(response);
  if (!commit.success) throw new Error('GitLab API error: unexpected commit response');
  // The commit changed every file, so it is each file's new last commit.
  return {
    branch: input.branch,
    commit_id: commit.data.id,
    files: patched.map((file) => ({ ...summary(file), last_commit_id: commit.data.id })),
  };
}
