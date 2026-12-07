import { gql } from 'graphql-tag';
import type { TypedDocumentNode } from '@graphql-typed-document-node/core';
import { GraphQLResponseError, type GraphQLClient } from '../../graphql/client';
import { extractSimpleId } from '../../utils/idConversion';
import { parseVersion } from '../../utils/version';
import { currentInstance, graphqlSupports } from '../instance-version';
import { fetchWorkItem, lookupQueries, type WorkItemLookup } from './lookup';
import type {
  CommentWorkItemInput,
  ReplyWorkItemInput,
  ResolveWorkItemThreadInput,
} from './schema';

interface Thread {
  id: string;
  resolvable: boolean;
  resolved: boolean;
  notes: { nodes: Array<{ system: boolean; internal: boolean | null }> };
}

interface Page<T> {
  nodes: T[];
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
}

interface Widget {
  type: string;
  discussions?: Page<Thread> | null;
}

interface Target {
  id: string;
  userPermissions: { createNote?: boolean; markNoteAsInternal?: boolean } | null;
  widgets: Widget[];
}

interface CreatedNote {
  id: string;
  internal: boolean | null;
  url: string | null;
  discussion: { id: string } | null;
}

// The permissions arrive in later schemas (createNote in 17.0, markNoteAsInternal before
// 18.0); older instances drop them and leave the checks to GitLab.
const PERMISSIONS = 'userPermissions { createNote @optional markNoteAsInternal @optional }';

// A page of threads with what a reply or a resolution has to check on each.
const THREAD_PAGE = `... on WorkItemWidgetNotes {
  discussions(first: 100, after: $after, filter: ALL_NOTES) {
    pageInfo { hasNextPage endCursor }
    nodes { id resolvable resolved notes(first: 1) { nodes { system internal } } }
  }
}`;

const TARGET = lookupQueries<Target, Record<string, unknown>>(
  'WorkItemNoteTarget',
  `id ${PERMISSIONS} widgets { type }`,
);

// A reply or a resolution reads the work item with its first page of threads.
const TARGET_WITH_THREADS = lookupQueries<Target, Record<string, unknown>>(
  'WorkItemThreadTarget',
  `id ${PERMISSIONS} widgets { type ${THREAD_PAGE} }`,
  ', $after: String',
);

const THREADS: TypedDocumentNode<
  { item: { widgets: Widget[] } | null },
  { id: string; after?: string }
> = gql`
  query WorkItemNoteThreads($id: WorkItemID!, $after: String) {
    item: workItem(id: $id) { widgets { type ${THREAD_PAGE} } }
  }
`;

const CREATE_NOTE: TypedDocumentNode<
  { createNote: { errors: string[]; note: CreatedNote | null } | null },
  { input: Record<string, unknown> }
> = gql`
  mutation CreateWorkItemNote($input: CreateNoteInput!) {
    createNote(input: $input) {
      errors
      note {
        id
        internal
        url
        discussion {
          id
        }
      }
    }
  }
`;

const RESOLVE_THREAD: TypedDocumentNode<
  {
    discussionToggleResolve: {
      errors: string[];
      discussion: { id: string; resolved: boolean } | null;
    } | null;
  },
  { input: { id: string; resolve: boolean } }
> = gql`
  mutation ResolveWorkItemThread($input: DiscussionToggleResolveInput!) {
    discussionToggleResolve(input: $input) {
      errors
      discussion {
        id
        resolved
      }
    }
  }
`;

/** Pages of 100 threads read to find one; a work item with more is refused, not guessed. */
const THREAD_PAGES = 50;

/**
 * How GitLab finds the quick actions of a note: from 16.7 in the top-level paragraphs of
 * the Markdown document, before that with patterns over the raw text.
 */
export type QuickActionSyntax = 'markdown' | 'patterns';

const COMMAND = /^\/[A-Za-z]/;
// A fence opened at column 0 is top-level: list items and quotes need a prefix or an indent.
// A fence indented 1-3 spaces is not trusted: it may sit in a list item that the next
// unindented line ends (CommonMark 0.31 5.2), leaving that line a top-level paragraph whose
// command runs. Refusing a note with an indented example is the safe side of that doubt.
// The info string after it may hold any character but a line ending, U+2028 included.
const OPEN_FENCE = /^(?:`{3,}|~{3,})/;
// CommonMark 0.31 4.5: a closing fence is indented up to 3 spaces and followed only by spaces or tabs.
const CLOSE_FENCE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;
// HTML blocks and >>> quotes hold lines without a prefix and end on markers of their own,
// so a fence-looking line inside one may open nothing. CommonMark 0.31 4.6: an HTML block
// starts with <? or <!, or with a tag name followed by a space, /, > or the line end (the
// start conditions 1-7, taken a little wider, which only refuses more).
const PREFIXLESS_CONTAINER = /^ {0,3}(?:<(?:[?!]|\/?[A-Za-z][A-Za-z0-9-]*(?:[\s/>]|$))|>>>)/;

/** The fence a line opens, if any. */
function openedFence(line: string): string | undefined {
  const fence = OPEN_FENCE.exec(line)?.[0];
  // CommonMark 0.31 4.5: the info string of a backtick fence holds no backtick.
  if (fence?.startsWith('`') && line.includes('`', fence.length)) return undefined;
  return fence;
}

/** Whether a line closes the given fence. */
function closesFence(line: string, fence: string): boolean {
  const close = CLOSE_FENCE.exec(line)?.[1];
  return close?.[0] === fence[0] && close.length >= fence.length;
}

/** The command lines outside every code fence GitLab's Markdown parser would see. */
function* markdownQuickActionLines(lines: string[]): Generator<string> {
  // Blocks before the first container are parsed before it is seen. Where a container ends
  // depends on the paragraph around it (an open tag cannot interrupt one), and an end placed
  // too early turns a closing fence into an opener, so no fence after it is trusted.
  let fencesTrusted = true;
  let fence: string | undefined;
  for (const line of lines) {
    if (fence !== undefined) {
      if (closesFence(line, fence)) fence = undefined;
      continue;
    }
    if (fencesTrusted && PREFIXLESS_CONTAINER.test(line)) fencesTrusted = false;
    fence = fencesTrusted ? openedFence(line) : undefined;
    if (fence === undefined && COMMAND.test(line)) yield line;
  }
}

/** indexOf for searches whose start never decreases, so each character is passed once. */
function forwardIndex(text: string, char: string): (from: number) => number {
  let found = text.indexOf(char);
  return (from) => {
    if (found >= 0 && found < from) found = text.indexOf(char, from);
    return found;
  };
}

/** The first value at least `min` in an ascending list, or -1. */
function firstAtLeast(sorted: number[], min: number): number {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (sorted[mid] < min) low = mid + 1;
    else high = mid;
  }
  return low < sorted.length ? low : -1;
}

/** The closers of the pattern scan's skips, as ascending text positions. */
interface PatternClosers {
  fenceLines: number[]; // starts of the lines that are exactly ```
  quoteLines: number[]; // starts of the lines that are exactly >>>
  tagCloseAt: number[]; // LFs followed by a closing tag that ends its line
  tagCloseEnd: number[]; // the end of each of those tags
}

function patternClosers(body: string): PatternClosers {
  const closers: PatternClosers = {
    fenceLines: [],
    quoteLines: [],
    tagCloseAt: [],
    tagCloseEnd: [],
  };
  const nextGt = forwardIndex(body, '>');
  for (let lf = body.indexOf('\n'); lf >= 0;) {
    const start = lf + 1;
    const next = body.indexOf('\n', start);
    const line = body.slice(start, next < 0 ? body.length : next);
    if (line === '```') closers.fenceLines.push(start);
    else if (line === '>>>') closers.quoteLines.push(start);
    const gt = line.startsWith('</') ? nextGt(start + 2) : -1;
    if (gt > start + 2 && (gt + 1 === body.length || body[gt + 1] === '\n')) {
      closers.tagCloseAt.push(lf);
      closers.tagCloseEnd.push(gt + 1);
    }
    lf = next;
  }
  return closers;
}

/** The end of a ``` or >>> block opened at `opener`, or -1. */
function blockEnd(lines: number[], opener: number): number {
  const found = firstAtLeast(lines, opener + 5); // a non-empty body, then LF before the closer
  return found < 0 ? -1 : lines[found] + 3;
}

/**
 * Where the skip matching at `p` ends, or -1 when none matches there. `openGt` must be
 * called with positions that never decrease.
 */
function patternSkipEnd(
  body: string,
  p: number,
  closers: PatternClosers,
  openGt: (from: number) => number,
): number {
  const lineStart = p === 0 || body[p - 1] === '\n';
  const fenceEnd = lineStart && body.startsWith('```', p) ? blockEnd(closers.fenceLines, p) : -1;
  if (fenceEnd >= 0) return fenceEnd;
  const codeEnd = body[p] === '`' ? body.indexOf('`', p + 2) : -1;
  if (codeEnd >= 0) return codeEnd + 1;
  if (!lineStart) return -1;
  if (body[p] === '<') {
    const gt = openGt(p + 1);
    const found =
      gt > p + 1 && body[gt + 1] === '\n' ? firstAtLeast(closers.tagCloseAt, gt + 3) : -1;
    return found < 0 ? -1 : closers.tagCloseEnd[found];
  }
  return body.startsWith('>>>', p) ? blockEnd(closers.quoteLines, p) : -1;
}

/**
 * The scan of Gitlab::QuickActions::Extractor before 16.7, one Ruby pattern applied left to
 * right: at each point a closed ``` block (`^```.+?\n```$`), inline code (`` `.+?` ``, across
 * lines too), an HTML block (`^<[^>]+?>\n.+?\n<\/[^>]+?>$`) or a >>> quote
 * (`^>>>.+?\n>>>$`) is skipped, and a line starting with / and a letter anywhere else is a
 * command. Ruby's ^ and $ break lines only at LF. The closers of each skip are collected
 * once, so an opener without one costs a lookup instead of a scan of the rest of the text.
 */
function* patternQuickActionLines(body: string): Generator<string> {
  const closers = patternClosers(body);
  const openGt = forwardIndex(body, '>');
  for (let p = 0; p < body.length;) {
    const skipEnd = patternSkipEnd(body, p, closers, openGt);
    if (skipEnd >= 0) {
      p = skipEnd;
    } else if ((p === 0 || body[p - 1] === '\n') && COMMAND.test(body.slice(p, p + 2))) {
      const start = p;
      const end = body.indexOf('\n', start);
      p = end < 0 ? body.length : end;
      yield body.slice(start, p);
    } else {
      p++;
    }
  }
}

/** The syntaxes the instance may use; both when its version is unknown. */
export function instanceQuickActionSyntaxes(): QuickActionSyntax[] {
  const version = currentInstance()?.version;
  if (!version || version === 'unknown') return ['markdown', 'patterns'];
  return [parseVersion(version) >= parseVersion('16.7') ? 'markdown' : 'patterns'];
}

/**
 * The first line GitLab would run as a quick action under any of the syntaxes: a line
 * starting with / and a letter where that syntax looks for commands. Unsure cases count as
 * commands, so a note is refused rather than acted on.
 */
export function quickActionLine(body: string, syntaxes: QuickActionSyntax[]): string | undefined {
  for (const line of quickActionLines(body, syntaxes)) return line;
  return undefined;
}

/** Every line GitLab would run as a quick action under any of the syntaxes, in text order per syntax. */
export function* quickActionLines(body: string, syntaxes: QuickActionSyntax[]): Generator<string> {
  // Both extractors start with content.delete!("\r"), so a CR joins the text around it.
  const text = body.replaceAll('\r', '');
  for (const syntax of syntaxes) {
    yield* syntax === 'markdown'
      ? markdownQuickActionLines(text.split('\n'))
      : patternQuickActionLines(text);
  }
}

function refuseQuickActions(body: string): void {
  const line = quickActionLine(body, instanceQuickActionSyntaxes());
  if (line !== undefined)
    throw new Error(
      `The note has a line GitLab would run as a quick action (${line.slice(0, 40)}); indent it or put it in a code block. Nothing was posted`,
    );
}

/** The work item, if it is visible and takes notes; with its first page of threads if asked. */
async function readTarget(
  client: GraphQLClient,
  lookup: WorkItemLookup,
  withThreads = false,
): Promise<Target> {
  if (withThreads && !graphqlSupports('WorkItemWidgetNotes', 'discussions'))
    throw new Error('This GitLab instance does not expose work item discussions');
  const target = await fetchWorkItem(
    client,
    withThreads ? TARGET_WITH_THREADS : TARGET,
    lookup,
    {},
  );
  if (!target) throw new Error('Work item not found or not accessible');
  if (!target.widgets.some((widget) => widget.type === 'NOTES'))
    throw new Error('This work item does not have a notes widget, so it takes no notes');
  return target;
}

/** Refuse what GitLab would refuse, or would quietly post with a wider visibility. */
function assertCanPost(target: Target, internal: boolean): void {
  if (target.userPermissions?.createNote === false)
    throw new Error('You do not have permission to comment on this work item');
  if (!internal) return;
  const allowed = target.userPermissions?.markNoteAsInternal;
  if (allowed === false)
    throw new Error(
      'Internal notes need at least the Reporter role on this work item. Nothing was posted',
    );
  // GitLab posts a requested internal note publicly when the author may not mark it.
  if (allowed === undefined)
    throw new Error(
      'This GitLab instance cannot tell whether you may post internal notes, and would post the note publicly if not. Nothing was posted',
    );
}

/** A discussion ID as GitLab returns it from list_discussions. */
function discussionGid(id: string): string {
  return id.startsWith('gid://') ? id : `gid://gitlab/Discussion/${id}`;
}

/**
 * The thread of this work item with the given ID. Older GitLab (18.0 included) looks the
 * discussion of a reply up anywhere and posts the reply to that discussion's own item, and
 * discussionToggleResolve never checks the item, so ownership is checked here against the
 * item's own discussions.
 */
async function findThread(client: GraphQLClient, target: Target, id: string): Promise<Thread> {
  const wanted = discussionGid(id);
  // The first page came with the work item; later ones are read by its global ID.
  let widgets = target.widgets;
  for (let page = 1; ; page++) {
    const discussions = widgets.find((widget) => widget.type === 'NOTES')?.discussions;
    if (!discussions) throw new Error('GitLab did not return the discussions of this work item');
    const thread = discussions.nodes.find((node) => node.id === wanted);
    if (thread) return thread;
    const { hasNextPage, endCursor } = discussions.pageInfo;
    if (!hasNextPage || !endCursor)
      throw new Error(
        `Discussion ${id} is not a thread of this work item; find it with browse_work_items list_discussions`,
      );
    if (page === THREAD_PAGES) break;
    // Each page needs the cursor of the one before, so the reads cannot run in parallel.
    const { item } = await client.request(THREADS, { id: target.id, after: endCursor });
    widgets = item?.widgets ?? [];
  }
  throw new Error(
    `Discussion ${id} is not among the first ${THREAD_PAGES * 100} threads of this work item`,
  );
}

function unconfirmed(what: string, detail?: string, cause?: unknown): Error {
  const reason = detail ? ` (${detail})` : '';
  return new Error(
    `GitLab did not confirm whether ${what}${reason}. Check browse_work_items list_discussions before trying again`,
    { cause },
  );
}

/**
 * The payload of a write GitLab ran before raising errors, or undefined when its outcome is
 * unknown. A request GitLab did not run (GraphQL errors without data, a 4xx) is rethrown.
 */
function payloadDespiteError<T>(error: unknown): T | undefined {
  if (error instanceof GraphQLResponseError) {
    if (error.data == null) throw error;
    return Object.values(error.data).some((payload) => payload != null)
      ? (error.data as T)
      : undefined;
  }
  const message = error instanceof Error ? error.message : String(error);
  const status = /^GraphQL request failed: (\d{3})/.exec(message)?.[1];
  if (status !== undefined && Number(status) < 500) throw error;
  return undefined;
}

/**
 * Send a write once. GraphQL errors without data (the request was not run) or a 4xx answer
 * mean GitLab refused it. GraphQL errors with the mutation's payload come after the write,
 * which is returned. Anything else (errors from inside the mutation, a timeout, a lost
 * connection, a 5xx) leaves the outcome unknown, so it is not retried.
 */
async function writeOnce<T, V>(
  client: GraphQLClient,
  document: TypedDocumentNode<T, V>,
  variables: V,
  what: string,
): Promise<T> {
  try {
    return await client.request(document, variables);
  } catch (error) {
    const payload = payloadDespiteError<T>(error);
    if (payload !== undefined) return payload;
    throw unconfirmed(what, error instanceof Error ? error.message : String(error), error);
  }
}

async function createNote(
  client: GraphQLClient,
  input: Record<string, unknown>,
): Promise<CreatedNote> {
  const what = 'the note was posted';
  const { createNote: result } = await writeOnce(client, CREATE_NOTE, { input }, what);
  if (result?.errors.length)
    throw new Error(`GitLab refused the note: ${result.errors.join('; ')}`);
  // Without errors, an answer that lacks the note does not show that none was posted.
  if (!result?.note) throw unconfirmed(what);
  return result.note;
}

function noteResult(target: Target, note: CreatedNote) {
  return {
    work_item_id: extractSimpleId(target.id),
    discussion_id: note.discussion?.id ?? null,
    note_id: note.id,
    internal: note.internal === true,
    url: note.url,
  };
}

/** Add a comment to a work item. */
export async function commentOnWorkItem(client: GraphQLClient, input: CommentWorkItemInput) {
  refuseQuickActions(input.body);
  const target = await readTarget(client, input);
  // createNote takes no permission precondition, so a role lost between this read and the
  // write still gets the note posted publicly; the result then reports internal: false.
  assertCanPost(target, input.internal === true);
  const note = await createNote(client, {
    noteableId: target.id,
    body: input.body,
    ...(input.internal !== undefined && { internal: input.internal }),
  });
  return noteResult(target, note);
}

/** Reply to a thread of a work item; the reply takes the thread's visibility. */
export async function replyOnWorkItem(client: GraphQLClient, input: ReplyWorkItemInput) {
  refuseQuickActions(input.body);
  const target = await readTarget(client, input, true);
  const thread = await findThread(client, target, input.discussion_id);
  const first = thread.notes.nodes[0];
  if (first?.system)
    throw new Error('This thread is a system note, which takes no replies. Nothing was posted');
  const internalThread = first?.internal === true;
  if (input.internal === true && !internalThread)
    throw new Error(
      'A reply takes the visibility of its thread, and this thread is not internal; post an internal comment instead. Nothing was posted',
    );
  // GitLab refuses a reply to an internal thread from an author who may not see internal
  // notes, so only a known lack of permission is refused here.
  assertCanPost(target, false);
  if (internalThread && target.userPermissions?.markNoteAsInternal === false)
    throw new Error(
      'This thread is internal, and replying to it needs at least the Reporter role. Nothing was posted',
    );
  const note = await createNote(client, {
    noteableId: target.id,
    discussionId: thread.id,
    body: input.body,
  });
  return noteResult(target, note);
}

/** Resolve or reopen a resolvable thread of a work item. */
export async function resolveWorkItemThread(
  client: GraphQLClient,
  input: ResolveWorkItemThreadInput,
) {
  const target = await readTarget(client, input, true);
  const thread = await findThread(client, target, input.discussion_id);
  if (!thread.resolvable)
    throw new Error(
      'This thread cannot be resolved: GitLab resolves threads, not single comments or system notes',
    );
  const result = {
    work_item_id: extractSimpleId(target.id),
    discussion_id: thread.id,
    resolved: input.resolved,
  };
  if (thread.resolved === input.resolved) return { ...result, changed: false };
  const what = `the thread was ${input.resolved ? 'resolved' : 'reopened'}`;
  const { discussionToggleResolve: toggled } = await writeOnce(
    client,
    RESOLVE_THREAD,
    { input: { id: thread.id, resolve: input.resolved } },
    what,
  );
  if (toggled?.errors.length)
    throw new Error(`GitLab refused to change the thread: ${toggled.errors.join('; ')}`);
  if (!toggled?.discussion) throw unconfirmed(what);
  if (toggled.discussion.resolved !== input.resolved)
    throw new Error(`GitLab did not ${input.resolved ? 'resolve' : 'reopen'} the thread`);
  return { ...result, changed: true };
}
