import * as z from 'zod';
import { ConnectionManager } from '../../services/ConnectionManager';
import { getGitLabApiUrlFromContext } from '../../oauth/token-context';
import { projectInCallScope } from '../../configuration/call-scope';
import { gitlab, GitLabApiError } from '../../utils/gitlab-api';
import { normalizeProjectId } from '../../utils/projectIdentifier';
import { encodeApiSegment } from '../../utils/api-path';
import { graphqlConfirms } from '../instance-version';
import { MERGE_REQUEST_DISCUSSION_COUNTS } from '../../graphql/mergeRequestDiscussionCounts';
import { GraphQLHttpError } from '../../graphql/client';
import { GITLAB_DEFAULT_PER_PAGE } from '../utils';
import type { MERGE_REQUEST_FACETS } from './schema-readonly';

type MergeRequestFacet = (typeof MERGE_REQUEST_FACETS)[number];

/** Entries of a commits or pipelines page when the caller names no page size. */
const FACET_PAGE_SIZE = GITLAB_DEFAULT_PER_PAGE;
/** Discussion pages counted when GitLab cannot count them itself (before 17.7). */
export const DISCUSSION_PAGES = 5;
const DISCUSSION_PAGE_SIZE = 100;
/** Reviewers read in one page, the API's largest. */
const REVIEWER_PAGE_SIZE = 100;

export interface MergeRequestContextInput {
  project_id: string;
  merge_request_iid?: string;
  include: MergeRequestFacet[];
  commits_page?: number;
  commits_per_page?: number;
  pipelines_page?: number;
  pipelines_per_page?: number;
}

/** A facet or part that could not be read; it is never presented as empty. */
export interface Unavailable {
  unavailable: 'denied' | 'failed';
  http_status?: number;
  message: string;
}

const BaseSchema = z.object({
  id: z.number(),
  iid: z.number(),
  sha: z.string().nullish(),
  // 16.1+; null while GitLab is still creating the merge request diff.
  prepared_at: z.string().nullish(),
});
type Base = z.infer<typeof BaseSchema>;

/** The merge request a facet reads: its owning project and IID. */
interface MergeRequestRef {
  projectId: string;
  iid: string;
}

function mergeRequestPath(ref: MergeRequestRef): string {
  return `projects/${normalizeProjectId(ref.projectId)}/merge_requests/${encodeApiSegment(ref.iid)}`;
}

const CommitSchema = z.object({
  id: z.string(),
  short_id: z.string(),
  title: z.string(),
  author_name: z.string().nullish(),
  authored_date: z.string().nullish(),
  committed_date: z.string().nullish(),
  web_url: z.string().nullish(),
});
const PipelineSchema = z.object({
  id: z.number(),
  iid: z.number().nullish(),
  project_id: z.number(),
  sha: z.string(),
  ref: z.string().nullish(),
  status: z.string(),
  source: z.string().nullish(),
  created_at: z.string().nullish(),
  web_url: z.string().nullish(),
});
const UserSchema = z.object({ username: z.string(), name: z.string() });
const ReviewerSchema = z.object({ user: UserSchema, state: z.string().nullish() });
const ApprovalsSchema = z.object({
  approved: z.boolean(),
  // EE only: Free reports approvals without rules.
  approvals_required: z.number().nullish(),
  approvals_left: z.number().nullish(),
  approved_by: z.array(z.object({ user: UserSchema })),
  user_has_approved: z.boolean().nullish(),
  user_can_approve: z.boolean().nullish(),
});
const DiscussionSchema = z.object({
  notes: z.array(z.object({ resolvable: z.boolean(), resolved: z.boolean().nullish() })),
});

interface PageOf<T> {
  page: number;
  next_page: number | null;
  items: T[];
}

type CommitsFacet = PageOf<z.infer<typeof CommitSchema>> & {
  /** The first commit is not the head the merge request was read with: it moved between reads. */
  head_moved?: true;
  /** GitLab was still creating the diff: the listing may be short and lack a next page. */
  diff_preparing?: true;
};
type PipelinesFacet = PageOf<z.infer<typeof PipelineSchema>> & {
  /** Pipelines of projects outside the call's scope, left out of `items`. */
  withheld_out_of_scope?: number;
};

interface ReviewFacet {
  reviewers:
    | { items: { username: string; name: string; state: string | null }[]; complete: boolean }
    | Unavailable;
  approvals:
    | {
        approved: boolean;
        approvals_required: number | null;
        approvals_left: number | null;
        approved_by: { username: string; name: string }[];
        user_has_approved: boolean | null;
        user_can_approve: boolean | null;
      }
    | Unavailable;
  /** `complete` is false when only the first discussions were counted. */
  discussions: { resolvable: number; resolved: number; complete: boolean } | Unavailable;
}

function parsed<T>(schema: z.ZodType<T>, value: unknown, what: string): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new Error(`GitLab returned an unexpected ${what}`);
  return result.data;
}

/** GitLab hides what the caller may not read behind 403 or 404. */
function unavailable(error: unknown): Unavailable {
  const message = error instanceof Error ? error.message : String(error);
  if (error instanceof GitLabApiError || error instanceof GraphQLHttpError) {
    const denied = error.status === 403 || error.status === 404;
    return { unavailable: denied ? 'denied' : 'failed', http_status: error.status, message };
  }
  return { unavailable: 'failed', message };
}

async function settle<T>(read: Promise<T>): Promise<T | Unavailable> {
  try {
    return await read;
  } catch (error) {
    return unavailable(error);
  }
}

async function readCommits(
  ref: MergeRequestRef,
  input: MergeRequestContextInput,
): Promise<CommitsFacet> {
  const page = input.commits_page ?? 1;
  const result = await gitlab.getPage<unknown>(`${mergeRequestPath(ref)}/commits`, {
    query: { page, per_page: input.commits_per_page ?? FACET_PAGE_SIZE },
  });
  const items = parsed(z.array(CommitSchema), result.items, 'commit listing').map((commit) => ({
    id: commit.id,
    short_id: commit.short_id,
    title: commit.title,
    author_name: commit.author_name ?? null,
    authored_date: commit.authored_date ?? null,
    committed_date: commit.committed_date ?? null,
    web_url: commit.web_url ?? null,
  }));
  return { page, next_page: result.nextPage, items };
}

/**
 * GitLab lists the pipelines the caller can read in the target and source projects; a fork's
 * pipelines keep their own project, which the call's scope must allow as well.
 */
async function readPipelines(
  ref: MergeRequestRef,
  input: MergeRequestContextInput,
): Promise<PipelinesFacet> {
  const page = input.pipelines_page ?? 1;
  const result = await gitlab.getPage<unknown>(`${mergeRequestPath(ref)}/pipelines`, {
    query: { page, per_page: input.pipelines_per_page ?? FACET_PAGE_SIZE },
  });
  const rows = parsed(z.array(PipelineSchema), result.items, 'pipeline listing');
  const checks = new Map<number, Promise<boolean>>();
  const allowed = await Promise.all(
    rows.map((row) => {
      let check = checks.get(row.project_id);
      if (!check) {
        check = projectInCallScope(String(row.project_id));
        checks.set(row.project_id, check);
      }
      return check;
    }),
  );
  const items = rows
    .filter((_, index) => allowed[index])
    .map((row) => ({
      id: row.id,
      iid: row.iid ?? null,
      project_id: row.project_id,
      sha: row.sha,
      ref: row.ref ?? null,
      status: row.status,
      source: row.source ?? null,
      created_at: row.created_at ?? null,
      web_url: row.web_url ?? null,
    }));
  const withheld = rows.length - items.length;
  return {
    page,
    next_page: result.nextPage,
    items,
    ...(withheld > 0 ? { withheld_out_of_scope: withheld } : {}),
  };
}

async function readReviewers(ref: MergeRequestRef): Promise<ReviewFacet['reviewers']> {
  const result = await gitlab.getPage<unknown>(`${mergeRequestPath(ref)}/reviewers`, {
    query: { page: 1, per_page: REVIEWER_PAGE_SIZE },
  });
  return {
    items: parsed(z.array(ReviewerSchema), result.items, 'reviewer listing').map((row) => ({
      username: row.user.username,
      name: row.user.name,
      state: row.state ?? null,
    })),
    complete: result.nextPage === null,
  };
}

async function readApprovals(ref: MergeRequestRef): Promise<ReviewFacet['approvals']> {
  const approvals = parsed(
    ApprovalsSchema,
    await gitlab.get(`${mergeRequestPath(ref)}/approvals`),
    'approvals',
  );
  return {
    approved: approvals.approved,
    approvals_required: approvals.approvals_required ?? null,
    approvals_left: approvals.approvals_left ?? null,
    approved_by: approvals.approved_by.map(({ user }) => ({
      username: user.username,
      name: user.name,
    })),
    user_has_approved: approvals.user_has_approved ?? null,
    user_can_approve: approvals.user_can_approve ?? null,
  };
}

/**
 * Counted by GitLab where its schema has the counts (17.7+); otherwise counted here from the
 * first discussion pages, a discussion being resolvable when one of its notes is and resolved
 * when all of its resolvable notes are.
 */
async function readDiscussionCounts(
  ref: MergeRequestRef,
  mr: Base,
): Promise<ReviewFacet['discussions']> {
  if (
    graphqlConfirms('MergeRequest', 'resolvableDiscussionsCount') &&
    graphqlConfirms('MergeRequest', 'resolvedDiscussionsCount')
  ) {
    const client = ConnectionManager.getInstance().getClient(getGitLabApiUrlFromContext());
    const result = await client.request(MERGE_REQUEST_DISCUSSION_COUNTS, {
      id: `gid://gitlab/MergeRequest/${mr.id}`,
    });
    const counts = result.mergeRequest;
    if (counts?.resolvableDiscussionsCount == null || counts.resolvedDiscussionsCount == null) {
      throw new Error('GitLab did not return discussion counts');
    }
    return {
      resolvable: counts.resolvableDiscussionsCount,
      resolved: counts.resolvedDiscussionsCount,
      complete: true,
    };
  }

  let resolvable = 0;
  let resolved = 0;
  for (let page = 1; page <= DISCUSSION_PAGES; page++) {
    const result = await gitlab.getPage<unknown>(`${mergeRequestPath(ref)}/discussions`, {
      query: { page, per_page: DISCUSSION_PAGE_SIZE },
    });
    for (const discussion of parsed(
      z.array(DiscussionSchema),
      result.items,
      'discussion listing',
    )) {
      const notes = discussion.notes.filter((note) => note.resolvable);
      if (notes.length === 0) continue;
      resolvable++;
      if (notes.every((note) => note.resolved === true)) resolved++;
    }
    if (result.nextPage === null) return { resolvable, resolved, complete: true };
  }
  return { resolvable, resolved, complete: false };
}

async function readReview(ref: MergeRequestRef, mr: Base): Promise<ReviewFacet> {
  const [reviewers, approvals, discussions] = await Promise.all([
    settle(readReviewers(ref)),
    settle(readApprovals(ref)),
    settle(readDiscussionCounts(ref, mr)),
  ]);
  return { reviewers, approvals, discussions };
}

/** Marks a commit page that disagrees with the merge request it was read alongside. */
function markCommits(commits: CommitsFacet | Unavailable, mr: Base): CommitsFacet | Unavailable {
  if (!('items' in commits)) return commits;
  const head = commits.page === 1 ? commits.items[0]?.id : undefined;
  return {
    ...commits,
    ...(head !== undefined && mr.sha && head !== mr.sha ? { head_moved: true } : {}),
    ...(mr.prepared_at === null ? { diff_preparing: true } : {}),
  };
}

/**
 * The merge request with the facets the caller asked for. Each facet is a separate read, not
 * one snapshot: a facet that fails is marked and the others are still returned. Facets that
 * need only the IID start together with the merge request itself.
 */
export async function readMergeRequestWithContext(
  input: MergeRequestContextInput,
  readBase: () => Promise<unknown>,
): Promise<Record<string, unknown>> {
  const base = readBase().then((raw) => ({
    raw: raw as Record<string, unknown>,
    mr: parsed(BaseSchema, raw, 'merge request'),
  }));
  const refOf = (iid: string): MergeRequestRef => ({ projectId: input.project_id, iid });
  const ref =
    input.merge_request_iid === undefined
      ? base.then(({ mr }) => refOf(String(mr.iid)))
      : Promise.resolve(refOf(input.merge_request_iid));
  const wants = (facet: MergeRequestFacet): boolean => input.include.includes(facet);

  const [{ raw, mr }, commits, pipelines, review] = await Promise.all([
    base,
    wants('commits') ? settle(ref.then((target) => readCommits(target, input))) : undefined,
    wants('pipelines') ? settle(ref.then((target) => readPipelines(target, input))) : undefined,
    wants('review')
      ? settle(base.then(({ mr: read }) => readReview(refOf(String(read.iid)), read)))
      : undefined,
  ]);

  const facets: Record<string, unknown> = {};
  if (commits !== undefined) facets.commits = markCommits(commits, mr);
  if (pipelines !== undefined) facets.pipelines = pipelines;
  if (review !== undefined) facets.review = review;
  return { ...raw, facets };
}
