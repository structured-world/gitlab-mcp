import { z } from 'zod';
import { gitlab } from '../../utils/gitlab-api';
import { normalizeProjectId } from '../../utils/projectIdentifier';
import { encodeApiSegment } from '../../utils/api-path';
import { parseVersion } from '../../utils/version';
import { currentInstance, instanceAtLeast } from '../instance-version';
import { flattenPositionToFormFields } from './position-fields';
import type { ManageDraftNotesInput, MergeRequestThreadPosition } from './schema';

/** First release whose draft notes API reads `position` on create and update. */
export const DRAFT_POSITION_MIN_VERSION = '16.3';

/**
 * First release whose draft note update keeps the stored position when none is sent;
 * from 16.3 up to 19.4 it stores the omitted position as nil, making a diff draft general.
 */
const UPDATE_KEEPS_POSITION_VERSION = '19.5';

type CreateInput = Extract<ManageDraftNotesInput, { action: 'create' }>;
type UpdateInput = Extract<ManageDraftNotesInput, { action: 'update' }>;

/** A draft note as GitLab returns it; a general draft has an empty or absent position. */
const DraftNoteSchema = z.object({
  id: z.number().optional(),
  position: z.record(z.string(), z.unknown()).nullish(),
});

/** Fields GitLab requires with any position, so a draft without them has none to keep. */
const REQUIRED_POSITION_KEYS = ['position_type', 'base_sha', 'start_sha', 'head_sha'] as const;

function draftsPath(input: { project_id: string; merge_request_iid: string | number }): string {
  return `projects/${normalizeProjectId(input.project_id)}/merge_requests/${encodeApiSegment(String(input.merge_request_iid))}/draft_notes`;
}

/** Older instances drop the position without an error, so a diff draft is refused there. */
function assertPositionSupported(): void {
  if (!instanceAtLeast(DRAFT_POSITION_MIN_VERSION)) {
    throw new Error(
      `A draft note on a diff line requires GitLab ${DRAFT_POSITION_MIN_VERSION}+: older ` +
        'instances drop its position and keep a general comment. Post the comment with ' +
        "manage_mr_discussion action 'thread' instead.",
    );
  }
}

/**
 * The stored position of a draft GitLab returned, or null for a general draft. GitLab returns
 * a general draft's position as a text position with null SHAs, paths and lines.
 */
function storedPosition(draft: unknown): Record<string, unknown> | null {
  const parsed = DraftNoteSchema.safeParse(draft);
  const position = parsed.success ? parsed.data.position : undefined;
  if (!position) return null;
  return REQUIRED_POSITION_KEYS.every((key) => typeof position[key] === 'string') ? position : null;
}

/** Whether `stored` holds every field of `sent`, nested ones included; extra fields are ignored. */
function holdsFields(stored: unknown, sent: Record<string, unknown>): boolean {
  if (stored === null || typeof stored !== 'object') return false;
  const storedFields = stored as Record<string, unknown>;
  return Object.entries(sent).every(([key, value]) => {
    if (value === undefined) return true;
    if (typeof value === 'object' && value !== null) {
      return holdsFields(storedFields[key], value as Record<string, unknown>);
    }
    return String(storedFields[key]) === String(value);
  });
}

/** Whether GitLab stored every position field it was sent. */
function keptPosition(draft: unknown, sent: MergeRequestThreadPosition): boolean {
  const stored = storedPosition(draft);
  return stored !== null && holdsFields(stored, sent);
}

/**
 * Creates a draft note. A diff draft is refused on instances known to drop its position;
 * where the version is unknown, a draft GitLab stored without its position is deleted and
 * the write refused, so a diff comment never turns into a general one.
 */
export async function createDraftNote(input: CreateInput): Promise<unknown> {
  const { note, position, in_reply_to_discussion_id, commit_id } = input;
  if (position) assertPositionSupported();

  const body: Record<string, unknown> = { note };
  if (position) flattenPositionToFormFields(body, position);
  if (in_reply_to_discussion_id) body.in_reply_to_discussion_id = in_reply_to_discussion_id;
  if (commit_id) body.commit_id = commit_id;

  const draft = await gitlab.post(draftsPath(input), { body, contentType: 'form' });
  if (!position || storedPosition(draft) !== null) return draft;

  const id = DraftNoteSchema.safeParse(draft).data?.id;
  const dropped = `GitLab dropped the position of the draft note (requires GitLab ${DRAFT_POSITION_MIN_VERSION}+)`;
  if (id === undefined) {
    throw new Error(`${dropped}; it returned no ID, so a general draft may remain.`);
  }
  try {
    await gitlab.delete(`${draftsPath(input)}/${encodeApiSegment(String(id))}`);
  } catch {
    throw new Error(`${dropped} and the general draft ${id} it created could not be deleted.`);
  }
  throw new Error(
    `${dropped}, so the general draft it created was deleted. Post the comment with ` +
      "manage_mr_discussion action 'thread' instead.",
  );
}

/** Whether a text-only update can clear the draft's position, given the known version. */
function updateMayClearPosition(): boolean {
  const version = currentInstance()?.version;
  if (version === undefined || version === 'unknown') return true;
  const parsed = parseVersion(version);
  return (
    parsed >= parseVersion(DRAFT_POSITION_MIN_VERSION) &&
    parsed < parseVersion(UPDATE_KEEPS_POSITION_VERSION)
  );
}

/**
 * Updates a draft note. Without a new position, the draft's current one is read and sent
 * again where GitLab would otherwise clear it; a new position is refused where GitLab
 * would drop it, and reported when GitLab answers without it.
 */
export async function updateDraftNote(input: UpdateInput): Promise<unknown> {
  const { draft_note_id, note, position } = input;
  const path = `${draftsPath(input)}/${encodeApiSegment(String(draft_note_id))}`;
  const body: Record<string, unknown> = { note };

  if (position) {
    assertPositionSupported();
    flattenPositionToFormFields(body, position);
  } else if (updateMayClearPosition()) {
    const current = storedPosition(await gitlab.get(path));
    if (current !== null) flattenPositionToFormFields(body, current);
  }

  const draft = await gitlab.put(path, { body, contentType: 'form' });
  if (position && !keptPosition(draft, position)) {
    throw new Error(
      `The draft note text was updated, but GitLab did not store the new position ` +
        `(requires GitLab ${DRAFT_POSITION_MIN_VERSION}+).`,
    );
  }
  return draft;
}
