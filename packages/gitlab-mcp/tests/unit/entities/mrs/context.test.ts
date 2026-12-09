import { mrsToolRegistry } from '../../../../src/entities/mrs/registry';
import { BrowseMergeRequestsSchema } from '../../../../src/entities/mrs/schema-readonly';
import { DISCUSSION_PAGES } from '../../../../src/entities/mrs/context';
import { graphqlConfirms } from '../../../../src/entities/instance-version';
import { runInCallScope } from '../../../../src/configuration/call-scope';
import { ScopeEnforcer } from '../../../../src/profiles/scope-enforcer';
import { MERGE_REQUEST_DISCUSSION_COUNTS } from '../../../../src/graphql/mergeRequestDiscussionCounts';
import { GraphQLHttpError } from '../../../../src/graphql/client';
import { installFetchMock, mockEnhancedFetch } from '../../helpers/fetch-mock';

const mockClient = { request: jest.fn() };

jest.mock('../../../../src/utils/fetch', () => ({ enhancedFetch: jest.fn() }));
jest.mock('../../../../src/services/ConnectionManager', () => ({
  // Plain functions: the shared fetch mock resets every jest.fn before each test.
  ConnectionManager: { getInstance: () => ({ getClient: () => mockClient }) },
}));
jest.mock('../../../../src/entities/instance-version', () => ({
  ...jest.requireActual<object>('../../../../src/entities/instance-version'),
  graphqlConfirms: jest.fn(),
}));
installFetchMock();
const mockConfirms = jest.mocked(graphqlConfirms);

const MR = '/api/v4/projects/test%2Fproject/merge_requests/7';
const HEAD = 'a'.repeat(40);

/** The merge request as GitLab returns it: a fork MR from project 2 into project 1. */
const mergeRequest = {
  id: 9001,
  iid: 7,
  project_id: 1,
  source_project_id: 2,
  target_project_id: 1,
  sha: HEAD,
  title: 'Add feature',
  blocking_discussions_resolved: false,
};

const commit = (id: string, title: string) => ({
  id,
  short_id: id.slice(0, 8),
  title,
  message: `${title}\n\nA long body that the facet leaves out.`,
  author_name: 'Dev',
  authored_date: '2026-12-01T10:00:00Z',
  committed_date: '2026-12-01T10:00:00Z',
  web_url: `https://gitlab.example.com/test/project/-/commit/${id}`,
});

const pipeline = (id: number, projectId: number, sha = HEAD) => ({
  id,
  iid: id - 100,
  project_id: projectId,
  sha,
  ref: projectId === 1 ? 'refs/merge-requests/7/head' : 'feature',
  status: 'success',
  source: projectId === 1 ? 'merge_request_event' : 'push',
  created_at: '2026-12-01T10:00:00Z',
  updated_at: '2026-12-01T10:05:00Z',
  web_url: `https://gitlab.example.com/p${projectId}/-/pipelines/${id}`,
});

const user = (username: string) => ({ id: 1, username, name: username.toUpperCase() });

type Route = unknown[][] | { resource: unknown } | number;

/** Answer GitLab by path: a listing as pages with X-Next-Page, a resource, or a status. */
function serve(routes: Record<string, Route>): void {
  mockEnhancedFetch.mockImplementation(async (input) => {
    const url = new URL(String(input));
    const route = routes[url.pathname];
    if (route === undefined) throw new Error(`unexpected request ${url.pathname}`);
    if (typeof route === 'number')
      return new Response('{"message":"denied"}', { status: route, statusText: 'Error' });
    if (!Array.isArray(route)) return new Response(JSON.stringify(route.resource));
    const page = Number(url.searchParams.get('page') ?? '1');
    return new Response(JSON.stringify(route[page - 1] ?? []), {
      headers: { 'x-next-page': page < route.length ? String(page + 1) : '' },
    });
  });
}

const requests = (): URL[] => mockEnhancedFetch.mock.calls.map(([url]) => new URL(String(url)));
const requestsTo = (pathname: string): URL[] =>
  requests().filter((url) => url.pathname === pathname);

const get = (args: Record<string, unknown> = {}) =>
  mrsToolRegistry.get('browse_merge_requests')!.handler({
    action: 'get',
    project_id: 'test/project',
    merge_request_iid: '7',
    ...args,
  }) as Promise<Record<string, unknown> & { facets: Record<string, Record<string, unknown>> }>;

const fullRoutes = (overrides: Record<string, Route> = {}): Record<string, Route> => ({
  [MR]: { resource: mergeRequest },
  [`${MR}/commits`]: [[commit(HEAD, 'Second'), commit('b'.repeat(40), 'First')]],
  [`${MR}/pipelines`]: [[pipeline(201, 1), pipeline(200, 2)]],
  [`${MR}/reviewers`]: [
    [
      { user: user('alice'), state: 'requested_changes', created_at: '2026-12-01T10:00:00Z' },
      { user: user('bob'), state: 'unreviewed', created_at: '2026-12-01T10:00:00Z' },
    ],
  ],
  [`${MR}/approvals`]: {
    resource: {
      approved: false,
      approvals_required: 2,
      approvals_left: 1,
      approved_by: [{ user: user('carol') }],
      user_has_approved: false,
      user_can_approve: true,
      suggested_approvers: [user('dave')],
    },
  },
  ...overrides,
});

beforeEach(() => {
  mockClient.request.mockReset();
  mockConfirms.mockReturnValue(true);
});

describe('browse_merge_requests get with facets', () => {
  // A get without include stays GitLab's merge request read in one request: callers that
  // never ask for facets see no new field and pay for no extra read.
  it('reads a merge request without include in one request and returns it unchanged', async () => {
    serve(fullRoutes());

    const result = await get();

    expect(result).toEqual(mergeRequest);
    expect(requests().map((url) => url.pathname)).toEqual([MR]);
    expect(mockClient.request).not.toHaveBeenCalled();
  });

  // A fork MR: the commits come from the MR itself, each pipeline keeps the project it ran
  // in (the target's merge request pipeline and the fork's branch pipeline), and the review
  // summary carries reviewer states, approvals and GitLab's own discussion counts. Long
  // commit messages are not returned.
  it('returns commits, pipelines with their projects and a review summary of a fork MR', async () => {
    serve(fullRoutes());
    mockClient.request.mockResolvedValue({
      mergeRequest: { resolvableDiscussionsCount: 4, resolvedDiscussionsCount: 3 },
    });

    const result = await get({ include: ['commits', 'pipelines', 'review'] });

    expect(result.title).toBe('Add feature');
    expect(result.facets.commits).toEqual({
      page: 1,
      next_page: null,
      items: [
        {
          id: HEAD,
          short_id: HEAD.slice(0, 8),
          title: 'Second',
          author_name: 'Dev',
          authored_date: '2026-12-01T10:00:00Z',
          committed_date: '2026-12-01T10:00:00Z',
          web_url: `https://gitlab.example.com/test/project/-/commit/${HEAD}`,
        },
        expect.objectContaining({ id: 'b'.repeat(40), title: 'First' }),
      ],
    });
    expect(JSON.stringify(result.facets.commits)).not.toContain('long body');
    expect(result.facets.pipelines).toEqual({
      page: 1,
      next_page: null,
      items: [
        {
          id: 201,
          iid: 101,
          project_id: 1,
          sha: HEAD,
          ref: 'refs/merge-requests/7/head',
          status: 'success',
          source: 'merge_request_event',
          created_at: '2026-12-01T10:00:00Z',
          web_url: 'https://gitlab.example.com/p1/-/pipelines/201',
        },
        expect.objectContaining({ id: 200, project_id: 2, ref: 'feature', source: 'push' }),
      ],
    });
    expect(result.facets.review).toEqual({
      reviewers: {
        items: [
          { username: 'alice', name: 'ALICE', state: 'requested_changes' },
          { username: 'bob', name: 'BOB', state: 'unreviewed' },
        ],
        complete: true,
      },
      approvals: {
        approved: false,
        approvals_required: 2,
        approvals_left: 1,
        approved_by: [{ username: 'carol', name: 'CAROL' }],
        user_has_approved: false,
        user_can_approve: true,
      },
      discussions: { resolvable: 4, resolved: 3, complete: true },
    });
    expect(mockClient.request).toHaveBeenCalledWith(MERGE_REQUEST_DISCUSSION_COUNTS, {
      id: 'gid://gitlab/MergeRequest/9001',
    });
  });

  // Commits and pipelines page on their own: a later commits page carries its own size and
  // continuation while the pipelines facet reads its first page at its own size.
  it('pages commits and pipelines independently', async () => {
    serve(
      fullRoutes({
        [`${MR}/commits`]: [
          [commit(HEAD, 'Third')],
          [commit('b'.repeat(40), 'Second')],
          [commit('c'.repeat(40), 'First')],
        ],
        [`${MR}/pipelines`]: [[pipeline(201, 1)], [pipeline(200, 1)]],
      }),
    );

    const result = await get({
      include: ['commits', 'pipelines'],
      commits_page: 2,
      commits_per_page: 1,
      pipelines_per_page: 1,
    });

    expect(result.facets.commits).toEqual({
      page: 2,
      next_page: 3,
      items: [expect.objectContaining({ title: 'Second' })],
    });
    expect(result.facets.pipelines).toEqual({
      page: 1,
      next_page: 2,
      items: [expect.objectContaining({ id: 201 })],
    });
    const [commits] = requestsTo(`${MR}/commits`);
    expect(Object.fromEntries(commits.searchParams)).toEqual({ page: '2', per_page: '1' });
    const [pipelines] = requestsTo(`${MR}/pipelines`);
    expect(Object.fromEntries(pipelines.searchParams)).toEqual({ page: '1', per_page: '1' });
  });

  // A facet the caller may not read is marked denied with GitLab's status, a failing one
  // failed, and neither is shown as an empty list; the other facets are still returned.
  it('marks denied and failed facets and still returns the readable ones', async () => {
    serve(
      fullRoutes({
        [`${MR}/pipelines`]: 403,
        [`${MR}/approvals`]: 404,
        [`${MR}/reviewers`]: 500,
      }),
    );
    mockClient.request.mockResolvedValue({
      mergeRequest: { resolvableDiscussionsCount: 0, resolvedDiscussionsCount: 0 },
    });

    const result = await get({ include: ['commits', 'pipelines', 'review'] });

    expect(result.facets.commits.items).toHaveLength(2);
    expect(result.facets.pipelines).toEqual({
      unavailable: 'denied',
      http_status: 403,
      message: expect.stringContaining('403'),
    });
    const review = result.facets.review;
    expect(review.approvals).toEqual({
      unavailable: 'denied',
      http_status: 404,
      message: expect.stringContaining('404'),
    });
    expect(review.reviewers).toEqual({
      unavailable: 'failed',
      http_status: 500,
      message: expect.stringContaining('500'),
    });
    expect(review.discussions).toEqual({ resolvable: 0, resolved: 0, complete: true });
  });

  // The MR and its commits are separate reads: when the first commit is not the head the MR
  // was read with, the push between them is reported rather than shown as one snapshot.
  it('reports a head that moved between the merge request and its commits', async () => {
    const pushed = 'd'.repeat(40);
    serve(fullRoutes({ [`${MR}/commits`]: [[commit(pushed, 'Pushed meanwhile')]] }));

    const result = await get({ include: ['commits'] });

    expect(result.facets.commits.head_moved).toBe(true);
    expect(result.sha).toBe(HEAD);
  });

  // Until GitLab has prepared the merge request diff (prepared_at null, 16.1+), its commit
  // listing can be short and end without a next page; the facet says so instead of passing
  // the page off as complete. An instance without the field (16.0) gets no marker.
  it('marks commits read while GitLab is still preparing the diff', async () => {
    serve(fullRoutes({ [MR]: { resource: { ...mergeRequest, prepared_at: null } } }));
    const preparing = await get({ include: ['commits'] });
    expect(preparing.facets.commits.diff_preparing).toBe(true);

    serve(
      fullRoutes({ [MR]: { resource: { ...mergeRequest, prepared_at: '2026-12-01T10:00:00Z' } } }),
    );
    const prepared = await get({ include: ['commits'] });
    expect(prepared.facets.commits).not.toHaveProperty('diff_preparing');

    serve(fullRoutes());
    const unknown = await get({ include: ['commits'] });
    expect(unknown.facets.commits).not.toHaveProperty('diff_preparing');
  });

  // Only the first page starts at the head, so a later page is never compared with it.
  it('does not compare a later commits page with the head', async () => {
    serve(
      fullRoutes({
        [`${MR}/commits`]: [[commit(HEAD, 'Head')], [commit('e'.repeat(40), 'Older')]],
      }),
    );

    const result = await get({ include: ['commits'], commits_page: 2, commits_per_page: 1 });

    expect(result.facets.commits).not.toHaveProperty('head_moved');
  });

  // A fork outside the call's scope keeps its pipelines out: only their count is reported,
  // and the target project's pipelines are still listed, its scope checked once.
  it("withholds a fork's pipelines outside the call's scope", async () => {
    serve(
      fullRoutes({
        [`${MR}/pipelines`]: [[pipeline(202, 1), pipeline(201, 1), pipeline(200, 2)]],
        '/api/v4/projects/1': { resource: { id: 1, path_with_namespace: 'test/project' } },
        '/api/v4/projects/2': { resource: { id: 2, path_with_namespace: 'outside/fork' } },
      }),
    );
    const scope = new ScopeEnforcer({ projects: ['test/project'] });

    const result = await runInCallScope(scope, () => get({ include: ['pipelines'] }));

    expect(result.facets.pipelines).toEqual({
      page: 1,
      next_page: null,
      items: [
        expect.objectContaining({ id: 202, project_id: 1 }),
        expect.objectContaining({ id: 201, project_id: 1 }),
      ],
      withheld_out_of_scope: 1,
    });
    expect(JSON.stringify(result.facets.pipelines)).not.toContain('p2/-/pipelines');
    expect(requestsTo('/api/v4/projects/1')).toHaveLength(1);
  });

  // Before GitLab counts discussions itself (17.7), they are counted from the listing: a
  // system note is not resolvable, a thread is resolved only when all its resolvable notes are.
  it('counts discussions from the listing where GitLab cannot count them', async () => {
    mockConfirms.mockReturnValue(false);
    const note = (resolvable: boolean, resolved?: boolean) => ({ body: 'x', resolvable, resolved });
    serve(
      fullRoutes({
        [`${MR}/discussions`]: [
          [
            { notes: [note(false)] },
            { notes: [note(true, true), note(true, true)] },
            { notes: [note(true, true), note(true, false)] },
          ],
          [{ notes: [note(true, false)] }, { notes: [note(true, true)] }],
        ],
      }),
    );

    const result = await get({ include: ['review'] });

    expect(result.facets.review.discussions).toEqual({
      resolvable: 4,
      resolved: 2,
      complete: true,
    });
    expect(mockClient.request).not.toHaveBeenCalled();
    expect(JSON.stringify(result.facets.review)).not.toContain('"body"');
  });

  // The count from the listing reads a bounded number of pages and says when it stopped early.
  it('stops counting discussions after its page budget and says the count is partial', async () => {
    mockConfirms.mockReturnValue(false);
    const pages = Array.from({ length: DISCUSSION_PAGES + 1 }, () => [
      { notes: [{ resolvable: true, resolved: true }] },
    ]);
    serve(fullRoutes({ [`${MR}/discussions`]: pages }));

    const result = await get({ include: ['review'] });

    expect(result.facets.review.discussions).toEqual({
      resolvable: DISCUSSION_PAGES,
      resolved: DISCUSSION_PAGES,
      complete: false,
    });
    expect(requestsTo(`${MR}/discussions`)).toHaveLength(DISCUSSION_PAGES);
  });

  // GitLab may return null counts; they are reported as unreadable, not as zero.
  it('marks discussion counts GitLab did not return as failed', async () => {
    serve(fullRoutes());
    mockClient.request.mockResolvedValue({ mergeRequest: null });

    const result = await get({ include: ['review'] });

    expect(result.facets.review.discussions).toEqual({
      unavailable: 'failed',
      message: 'GitLab did not return discussion counts',
    });
  });

  // A discussion-count query GitLab refuses with 403 is a denial, like a refused REST read,
  // and keeps its HTTP status.
  it('marks discussion counts refused over GraphQL as denied with the status', async () => {
    serve(fullRoutes());
    mockClient.request.mockRejectedValue(new GraphQLHttpError(403, 'Forbidden'));

    const result = await get({ include: ['review'] });

    expect(result.facets.review.discussions).toEqual({
      unavailable: 'denied',
      http_status: 403,
      message: 'GraphQL request failed: 403 Forbidden',
    });
  });

  // GitLab Free reports approvals without rules, and older entities leave optional fields
  // out: what GitLab did not send is null, never invented.
  it('reports fields GitLab did not send as null', async () => {
    serve(
      fullRoutes({
        [`${MR}/commits`]: [[{ id: HEAD, short_id: 'aaaaaaaa', title: 'Bare' }]],
        [`${MR}/pipelines`]: [[{ id: 5, project_id: 1, sha: HEAD, status: 'running' }]],
        [`${MR}/reviewers`]: [[{ user: user('erin') }]],
        [`${MR}/approvals`]: { resource: { approved: true, approved_by: [] } },
      }),
    );
    mockClient.request.mockRejectedValue('GraphQL unavailable');

    const result = await get({ include: ['commits', 'pipelines', 'review'] });

    expect(result.facets.commits.items).toEqual([
      {
        id: HEAD,
        short_id: 'aaaaaaaa',
        title: 'Bare',
        author_name: null,
        authored_date: null,
        committed_date: null,
        web_url: null,
      },
    ]);
    expect(result.facets.pipelines.items).toEqual([
      {
        id: 5,
        iid: null,
        project_id: 1,
        sha: HEAD,
        ref: null,
        status: 'running',
        source: null,
        created_at: null,
        web_url: null,
      },
    ]);
    expect(result.facets.review).toEqual({
      reviewers: { items: [{ username: 'erin', name: 'ERIN', state: null }], complete: true },
      approvals: {
        approved: true,
        approvals_required: null,
        approvals_left: null,
        approved_by: [],
        user_has_approved: null,
        user_can_approve: null,
      },
      discussions: { unavailable: 'failed', message: 'GraphQL unavailable' },
    });
  });

  // A listing of an unexpected shape fails its facet with a clear reason instead of
  // passing malformed entries on.
  it('fails a facet whose listing has an unexpected shape', async () => {
    serve(fullRoutes({ [`${MR}/commits`]: [[{ id: 42 }]] }));

    const result = await get({ include: ['commits'] });

    expect(result.facets.commits).toEqual({
      unavailable: 'failed',
      message: 'GitLab returned an unexpected commit listing',
    });
  });

  // Found by its source branch, the MR's own IID addresses the facets.
  it('reads facets of a merge request found by its source branch', async () => {
    serve({
      '/api/v4/projects/test%2Fproject/merge_requests': [[mergeRequest]],
      [`${MR}/commits`]: [[commit(HEAD, 'Head')]],
    });

    const result = await get({
      merge_request_iid: undefined,
      branch_name: 'feature',
      include: ['commits'],
    });

    expect(result.facets.commits.items).toHaveLength(1);
    const [listing] = requestsTo('/api/v4/projects/test%2Fproject/merge_requests');
    expect(listing.searchParams.get('source_branch')).toBe('feature');
  });

  // A merge request that cannot be read fails the call: facets never stand in for it.
  it('fails when the merge request itself cannot be read', async () => {
    serve(fullRoutes({ [MR]: 404 }));

    await expect(get({ include: ['commits', 'review'] })).rejects.toThrow(/404/);
  });
});

describe('browse_merge_requests get facet parameters', () => {
  const parse = (args: Record<string, unknown>) =>
    BrowseMergeRequestsSchema.safeParse({ project_id: 'g/p', merge_request_iid: '7', ...args });

  // A facet page without its facet would be silently ignored, so it is refused.
  it('refuses a facet page whose facet is not included', () => {
    const result = parse({ action: 'get', include: ['pipelines'], commits_page: 2 });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].message).toBe("'commits_page' needs 'commits' in include");
  });

  it('refuses facets on actions other than get', () => {
    const result = parse({ action: 'diffs', include: ['commits'] });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].message).toBe("'include' is only valid for 'get' action");
  });

  it('refuses an empty include and an unknown facet', () => {
    expect(parse({ action: 'get', include: [] }).success).toBe(false);
    expect(parse({ action: 'get', include: ['diffs'] }).success).toBe(false);
  });

  it('accepts facet pages up to the API maximum and refuses larger ones', () => {
    expect(parse({ action: 'get', include: ['commits'], commits_per_page: 100 }).success).toBe(
      true,
    );
    expect(parse({ action: 'get', include: ['commits'], commits_per_page: 101 }).success).toBe(
      false,
    );
  });
});
