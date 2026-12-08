import { print } from 'graphql';
import { workitemsToolRegistry } from '../../../../src/entities/workitems/registry';
import { GraphQLResponseError } from '../../../../src/graphql/client';
import { GitLabApiError } from '../../../../src/utils/gitlab-api';

const mockRequest = jest.fn();
const mockGetPage = jest.fn();
const mockUnsupported = new Set<string>();
const mockConfirmed = new Set<string>();
const mockInstance: { version?: string } = {};
jest.mock('../../../../src/services/ConnectionManager', () => ({
  ConnectionManager: { getInstance: () => ({ getClient: () => ({ request: mockRequest }) }) },
}));
jest.mock('../../../../src/entities/instance-version', () => ({
  currentInstance: () =>
    mockInstance.version === undefined ? undefined : { version: mockInstance.version, tier: null },
  graphqlSupports: (type: string, field?: string) => !mockUnsupported.has(`${type}.${field}`),
  graphqlConfirms: (type: string, field: string) => mockConfirmed.has(`${type}.${field}`),
}));
jest.mock('../../../../src/utils/gitlab-api', () => ({
  ...jest.requireActual('../../../../src/utils/gitlab-api'),
  gitlab: { getPage: (...args: unknown[]) => mockGetPage(...args) },
}));

const browse = workitemsToolRegistry.get('browse_work_items')!.handler;
const lookup = { action: 'list_related_merge_requests', namespace: 'test/project', iid: '7' };

const graphqlMr = {
  id: 'gid://gitlab/MergeRequest/301',
  iid: '12',
  title: 'Fix login',
  state: 'opened',
  draft: false,
  reference: 'test/project!12',
  webUrl: 'https://gitlab.example.com/test/project/-/merge_requests/12',
  createdAt: '2026-01-02T00:00:00Z',
  mergedAt: null,
  author: { username: 'dev' },
};
const listed = {
  id: '301',
  iid: '12',
  title: 'Fix login',
  state: 'opened',
  draft: false,
  reference: 'test/project!12',
  webUrl: 'https://gitlab.example.com/test/project/-/merge_requests/12',
  createdAt: '2026-01-02T00:00:00Z',
  mergedAt: null,
  author: 'dev',
};
const restMr = {
  id: 301,
  iid: 12,
  title: 'Fix login',
  state: 'opened',
  draft: false,
  references: { full: 'test/project!12' },
  web_url: 'https://gitlab.example.com/test/project/-/merge_requests/12',
  created_at: '2026-01-02T00:00:00Z',
  merged_at: null,
  author: { username: 'dev' },
};

const connection = (nodes: unknown[], endCursor: string | null = null) => ({
  nodes,
  pageInfo: { hasNextPage: endCursor !== null, endCursor },
});
const item = (widgets: unknown[], project: unknown = { fullPath: 'test/project' }) => ({
  id: 'gid://gitlab/WorkItem/19',
  iid: '7',
  project,
  widgets,
});
const development = (related: unknown) => ({ type: 'DEVELOPMENT', relatedMergeRequests: related });

beforeEach(() => {
  mockRequest.mockReset();
  mockGetPage.mockReset();
  mockUnsupported.clear();
  mockConfirmed.clear();
  mockInstance.version = '19.6.1';
});

// GitLab 17.7+ lists related merge requests through the work item's development widget,
// and its cursor order and continuation are passed through untouched.
it('reads a page from the development widget and keeps the GitLab cursor', async () => {
  mockRequest.mockResolvedValueOnce({
    container: { item: item([development(connection([graphqlMr], 'next-cursor'))]) },
  });
  await expect(browse({ ...lookup, first: 5, after: 'prev-cursor' })).resolves.toEqual({
    mergeRequests: [listed],
    hasMore: true,
    endCursor: 'next-cursor',
  });
  const [document, variables] = mockRequest.mock.calls[0];
  expect(print(document)).toContain('relatedMergeRequests(first: $first, after: $after)');
  expect(variables).toMatchObject({ namespacePath: 'test/project', iid: '7', first: 5 });
  expect(variables.after).toBe('prev-cursor');
  expect(mockGetPage).not.toHaveBeenCalled();
});

// An empty page is an answer, not an error: the item is visible and has no related MRs.
it('returns an empty page when nothing relates to the work item', async () => {
  mockRequest.mockResolvedValueOnce({ container: { item: item([development(connection([]))]) } });
  await expect(browse(lookup)).resolves.toEqual({
    mergeRequests: [],
    hasMore: false,
    endCursor: null,
  });
});

// A work item the user cannot see is denied, never reported as having no related MRs.
it('reports a missing or inaccessible work item instead of an empty page', async () => {
  mockRequest.mockResolvedValueOnce({ container: { item: null } });
  await expect(browse(lookup)).rejects.toThrow('Work item not found or not accessible');
  expect(mockGetPage).not.toHaveBeenCalled();
});

// GitLab resolves related MRs only for project work items (WorkItemRelatedResolver returns
// none for group-level items), so an epic is unsupported rather than empty.
it('refuses a group work item as unsupported, without REST fallback', async () => {
  mockRequest.mockResolvedValueOnce({
    container: { item: item([development(connection([]))], null) },
  });
  await expect(browse(lookup)).rejects.toThrow('only to work items of a project');
  expect(mockGetPage).not.toHaveBeenCalled();
});

it('reports a widget that returned no connection instead of an empty page', async () => {
  mockRequest.mockResolvedValueOnce({ container: { item: item([development(null)]) } });
  await expect(browse(lookup)).rejects.toThrow('did not return the related merge requests');
});

// Before 17.6 the field does not exist; REST lists the same merge requests from 16.0, and the
// position after its page comes back as a cursor the next call continues through REST.
it('falls back to REST when the schema has no related merge request field', async () => {
  mockUnsupported.add('WorkItemWidgetDevelopment.relatedMergeRequests');
  mockRequest.mockResolvedValueOnce({ container: { item: item([]) } });
  mockGetPage.mockResolvedValueOnce({ items: [restMr], nextPage: 2 });
  await expect(browse({ ...lookup, first: 10 })).resolves.toEqual({
    mergeRequests: [listed],
    hasMore: true,
    endCursor: 'offset:10',
  });
  expect(print(mockRequest.mock.calls[0][0])).not.toContain('relatedMergeRequests');
  expect(mockGetPage).toHaveBeenCalledWith(
    'projects/test%2Fproject/issues/7/related_merge_requests',
    { query: { page: 1, per_page: 10 } },
  );
});

// GitLab 17.6 declares the field but its resolver returns no merge requests
// (DevelopmentType#related_merge_requests is MergeRequest.none until 17.7), and an unknown
// version may be 17.6: both read REST, which lists them on every supported release.
it.each([['17.6.0'], ['17.6.8'], ['unknown'], [undefined]])(
  'reads REST on GitLab %s even though the schema has the field',
  async (version) => {
    mockInstance.version = version;
    mockRequest.mockResolvedValueOnce({ container: { item: item([]) } });
    mockGetPage.mockResolvedValueOnce({ items: [restMr], nextPage: null });
    await expect(browse(lookup)).resolves.toEqual({
      mergeRequests: [listed],
      hasMore: false,
      endCursor: null,
    });
    expect(print(mockRequest.mock.calls[0][0])).not.toContain('relatedMergeRequests');
  },
);

it('reads the development widget from GitLab 17.7', async () => {
  mockInstance.version = '17.7.0';
  mockRequest.mockResolvedValueOnce({
    container: { item: item([development(connection([graphqlMr]))]) },
  });
  await expect(browse(lookup)).resolves.toMatchObject({ mergeRequests: [listed] });
  expect(mockGetPage).not.toHaveBeenCalled();
});

// The cursor holds the position reached, so a continuation returns the merge requests right
// after the last one returned whatever `first` it sends; the page size is the largest
// divisor of that position within `first`, since REST pages start at multiples of it.
it.each([
  [10, 'offset:10', { page: 2, per_page: 10 }, 'offset:20'],
  [20, 'offset:10', { page: 2, per_page: 10 }, 'offset:20'],
  [20, 'offset:40', { page: 3, per_page: 20 }, 'offset:60'],
  [8, 'offset:12', { page: 3, per_page: 6 }, 'offset:18'],
  // 9 = 3 * 3 and 3 > 2, so only single rows start right after the ninth.
  [2, 'offset:9', { page: 10, per_page: 1 }, 'offset:10'],
])('continues with first %d from %s at %j', async (first, after, query, next) => {
  mockRequest.mockResolvedValueOnce({ container: { item: item([]) } });
  mockGetPage.mockResolvedValueOnce({ items: [restMr], nextPage: query.page + 1 });
  await expect(browse({ ...lookup, first, after })).resolves.toEqual({
    mergeRequests: [listed],
    hasMore: true,
    endCursor: next,
  });
  expect(print(mockRequest.mock.calls[0][0])).not.toContain('relatedMergeRequests');
  expect(mockGetPage.mock.calls[0][1]).toEqual({ query });
});

it('ends a REST listing on its last page', async () => {
  mockRequest.mockResolvedValueOnce({ container: { item: item([]) } });
  mockGetPage.mockResolvedValueOnce({ items: [], nextPage: null });
  await expect(browse({ ...lookup, after: 'offset:40' })).resolves.toEqual({
    mergeRequests: [],
    hasMore: false,
    endCursor: null,
  });
});

// REST rows are external data: a row without the fields a merge request has is refused,
// not passed on as one.
it.each([
  [{ ...restMr, iid: undefined }],
  [{ ...restMr, web_url: 7 }],
  [{ ...restMr, author: 'dev' }],
])('refuses a REST row that is not a merge request (%j)', async (row) => {
  mockUnsupported.add('WorkItemWidgetDevelopment.relatedMergeRequests');
  mockRequest.mockResolvedValueOnce({ container: { item: item([]) } });
  mockGetPage.mockResolvedValueOnce({ items: [row], nextPage: null });
  await expect(browse(lookup)).rejects.toThrow(
    'GitLab returned a related merge request in an unexpected shape',
  );
});

// A merge request whose author account is gone comes back without one from either API.
it.each([
  [
    'the development widget',
    () =>
      mockRequest.mockResolvedValueOnce({
        container: { item: item([development(connection([{ ...graphqlMr, author: null }]))]) },
      }),
  ],
  [
    'REST',
    () => {
      mockUnsupported.add('WorkItemWidgetDevelopment.relatedMergeRequests');
      mockRequest.mockResolvedValueOnce({ container: { item: item([]) } });
      mockGetPage.mockResolvedValueOnce({ items: [{ ...restMr, author: null }], nextPage: null });
    },
  ],
])('lists a merge request without an author from %s', async (_source, arrange) => {
  arrange();
  await expect(browse(lookup)).resolves.toMatchObject({
    mergeRequests: [{ ...listed, author: null }],
  });
});

// Optional REST fields of older releases read as their absence.
it('reads a REST row without draft and references', async () => {
  mockUnsupported.add('WorkItemWidgetDevelopment.relatedMergeRequests');
  mockRequest.mockResolvedValueOnce({ container: { item: item([]) } });
  const older: Record<string, unknown> = { ...restMr };
  delete older.draft;
  delete older.references;
  mockGetPage.mockResolvedValueOnce({ items: [older], nextPage: null });
  await expect(browse(lookup)).resolves.toMatchObject({
    mergeRequests: [{ ...listed, draft: false, reference: null }],
  });
});

// With the schema unknown the native query is tried; a rejection of the field moves to REST.
it('falls back to REST when an unconfirmed schema rejects the field', async () => {
  mockRequest
    .mockRejectedValueOnce(
      new GraphQLResponseError(
        ["Field 'relatedMergeRequests' doesn't exist on type 'WorkItemWidgetDevelopment'"],
        null,
      ),
    )
    .mockResolvedValueOnce({ container: { item: item([]) } });
  mockGetPage.mockResolvedValueOnce({ items: [restMr], nextPage: null });
  await expect(browse(lookup)).resolves.toMatchObject({ mergeRequests: [listed] });
  expect(mockRequest).toHaveBeenCalledTimes(2);
});

it('does not hide an error from a schema that confirms the field', async () => {
  mockConfirmed.add('WorkItemWidgetDevelopment.relatedMergeRequests');
  const error = new GraphQLResponseError(['relatedMergeRequests: field call limit'], null);
  mockRequest.mockRejectedValueOnce(error);
  await expect(browse(lookup)).rejects.toBe(error);
  expect(mockGetPage).not.toHaveBeenCalled();
});

it('rethrows an unrelated GraphQL failure instead of falling back', async () => {
  mockRequest.mockRejectedValueOnce(new GraphQLResponseError(['Internal server error'], null));
  await expect(browse(lookup)).rejects.toThrow('Internal server error');
  expect(mockGetPage).not.toHaveBeenCalled();
});

// A type without the development widget is still an issue record the REST endpoint covers.
it('uses REST for a project work item whose type has no development widget', async () => {
  mockRequest.mockResolvedValueOnce({ container: { item: item([{ type: 'NOTES' }]) } });
  mockGetPage.mockResolvedValueOnce({ items: [restMr], nextPage: null });
  await expect(browse(lookup)).resolves.toMatchObject({ mergeRequests: [listed] });
  expect(mockRequest).toHaveBeenCalledTimes(1);
});

it('refuses a GraphQL cursor once the listing had to move to REST', async () => {
  mockRequest.mockResolvedValueOnce({ container: { item: item([{ type: 'NOTES' }]) } });
  await expect(browse({ ...lookup, after: 'graphql-cursor' })).rejects.toThrow(
    'belongs to a different listing',
  );
  expect(mockGetPage).not.toHaveBeenCalled();
});

it('refuses a group work item on the REST path too', async () => {
  mockUnsupported.add('WorkItemWidgetDevelopment.relatedMergeRequests');
  mockRequest.mockResolvedValueOnce({ container: { item: item([], null) } });
  await expect(browse(lookup)).rejects.toThrow('only to work items of a project');
  expect(mockGetPage).not.toHaveBeenCalled();
});

it('reports a REST 404 as an inaccessible work item', async () => {
  mockUnsupported.add('WorkItemWidgetDevelopment.relatedMergeRequests');
  mockRequest.mockResolvedValueOnce({ container: { item: item([]) } });
  mockGetPage.mockRejectedValueOnce(new GitLabApiError(404, '', 'GitLab API error: 404'));
  await expect(browse(lookup)).rejects.toThrow('Work item not found or not accessible');
});

// Any other REST failure keeps its own error, so a server fault is not read as a missing item.
it('passes other REST failures through unchanged', async () => {
  mockUnsupported.add('WorkItemWidgetDevelopment.relatedMergeRequests');
  mockRequest.mockResolvedValueOnce({ container: { item: item([]) } });
  const failure = new GitLabApiError(500, '', 'GitLab API error: 500');
  mockGetPage.mockRejectedValueOnce(failure);
  await expect(browse(lookup)).rejects.toBe(failure);
});

it('looks the work item up by global ID', async () => {
  mockRequest.mockResolvedValueOnce({ item: item([development(connection([graphqlMr]))]) });
  await expect(browse({ action: 'list_related_merge_requests', id: '19' })).resolves.toMatchObject({
    mergeRequests: [listed],
  });
  expect(mockRequest.mock.calls[0][1]).toMatchObject({ id: 'gid://gitlab/WorkItem/19' });
});

// Page sizes stay bounded and a work item must be named before any GitLab call.
it.each([{ first: 0 }, { first: 101 }, { after: '' }, { namespace: undefined, iid: undefined }])(
  'rejects invalid input %j before GitLab I/O',
  async (invalid) => {
    await expect(browse({ ...lookup, ...invalid })).rejects.toThrow();
    expect(mockRequest).not.toHaveBeenCalled();
  },
);
