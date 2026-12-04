import { print, type DocumentNode } from 'graphql';
import { searchToolRegistry } from '../../../../src/entities/search/registry';
import { BrowseSearchSchema } from '../../../../src/entities/search/schema-readonly';
import { gitlab, GitLabApiError } from '../../../../src/utils/gitlab-api';
import {
  currentInstance,
  graphqlSupports,
  instanceAtLeast,
} from '../../../../src/entities/instance-version';
import { StructuredToolError } from '../../../../src/utils/error-handler';

jest.mock('../../../../src/utils/gitlab-api', () => {
  const actual = jest.requireActual('../../../../src/utils/gitlab-api');
  return { ...actual, gitlab: { get: jest.fn() } };
});

jest.mock('../../../../src/entities/instance-version', () => ({
  instanceAtLeast: jest.fn(() => true),
  graphqlSupports: jest.fn(() => true),
  currentInstance: jest.fn(() => ({ version: '18.10.0', tier: 'ultimate' })),
}));

const mockRequest = jest.fn();
jest.mock('../../../../src/services/ConnectionManager', () => ({
  ConnectionManager: { getInstance: () => ({ getClient: () => ({ request: mockRequest }) }) },
}));

jest.mock('../../../../src/oauth/token-context', () => ({
  getGitLabApiUrlFromContext: jest.fn(() => 'https://gitlab.example.com'),
}));

jest.mock('../../../../src/config', () => ({
  isActionDenied: jest.fn(() => false),
}));

const mockGet = gitlab.get as jest.Mock;
const mockAtLeast = instanceAtLeast as jest.MockedFunction<typeof instanceAtLeast>;
const mockSupports = graphqlSupports as jest.MockedFunction<typeof graphqlSupports>;
const mockCurrentInstance = currentInstance as jest.MockedFunction<typeof currentInstance>;
const tool = searchToolRegistry.get('browse_search')!;

/** The structured payload a tool error carries, for asserting what the agent sees. */
async function structuredFailure(args: unknown): Promise<Record<string, unknown>> {
  try {
    await tool.handler(args);
  } catch (error) {
    expect(error).toBeInstanceOf(StructuredToolError);
    return (error as StructuredToolError).structuredError as unknown as Record<string, unknown>;
  }
  throw new Error('expected the handler to fail');
}

beforeEach(() => {
  jest.clearAllMocks();
  mockAtLeast.mockReturnValue(true);
  mockSupports.mockReturnValue(true);
});

describe('browse_search semantic action', () => {
  // GitLab answers with an object grouped by file, not the array its docs show.
  it('calls the semantic endpoint with q and returns confidence and file results', async () => {
    const files = [
      {
        path: 'app/auth.rb',
        blob_id: 'abc',
        file_url: 'https://gitlab.example.com/g/p/-/blob/main/app/auth.rb',
        score: 0.9,
        snippet_ranges: [{ start_line: 1, end_line: 5, content: 'def auth', score: 0.9 }],
      },
    ];
    mockGet.mockResolvedValue({ confidence: 'high', results: files });

    const result = await tool.handler({
      action: 'semantic',
      project_id: 'g/p',
      search: 'authentication middleware',
      directory_path: 'app/',
      limit: 5,
      knn: 20,
    });

    expect(mockGet).toHaveBeenCalledWith('projects/g%2Fp/search/semantic', {
      query: { q: 'authentication middleware', directory_path: 'app/', limit: 5, knn: 20 },
    });
    expect(result).toEqual({ project_id: 'g/p', confidence: 'high', count: 1, results: files });
  });

  // No matches is an answer, not an error: an empty result list with GitLab's confidence.
  it('reports no matches as an empty result list', async () => {
    mockGet.mockResolvedValue({ confidence: 'unknown', results: [] });
    const result = await tool.handler({ action: 'semantic', project_id: 7, search: 'nothing' });
    expect(result).toEqual({ project_id: '7', confidence: 'unknown', count: 0, results: [] });
  });

  // An answer without a result list is not a search that found nothing.
  it.each([{ confidence: 'high' }, { confidence: 'high', results: 'none' }, null])(
    'reports an unexpected semantic answer %j as an error',
    async (answer) => {
      mockGet.mockResolvedValue(answer);
      const failure = await structuredFailure({
        action: 'semantic',
        project_id: 'g/p',
        search: 'x',
      });
      expect(failure).toMatchObject({ error_code: 'API_ERROR', action: 'semantic' });
      expect(failure.message).toContain('without a result list');
    },
  );

  // The feature missing on the instance must not look like a search that found nothing.
  it('reports semantic search not set up on the instance distinctly', async () => {
    mockGet.mockRejectedValue(
      new GitLabApiError(
        404,
        '404 Semantic code search is not available Not Found',
        'GitLab API error: 404',
      ),
    );
    const failure = await structuredFailure({ action: 'semantic', project_id: 'g/p', search: 'x' });
    expect(failure).toMatchObject({
      error_code: 'API_ERROR',
      action: 'semantic',
      http_status: 404,
    });
    expect(failure.message).toContain('not available on this GitLab instance');
    expect(failure.suggested_fix).toContain("scope 'blobs'");
  });

  // A project GitLab has not indexed yet carries GitLab's reason through.
  it('reports a project without embeddings with the indexing reason', async () => {
    mockGet.mockRejectedValue(
      new GitLabApiError(422, 'Indexing in progress', 'GitLab API error: 422'),
    );
    const failure = await structuredFailure({ action: 'semantic', project_id: 'g/p', search: 'x' });
    expect(failure).toMatchObject({ http_status: 422, gitlab_error: 'Indexing in progress' });
    expect(failure.message).toContain('Indexing in progress');
  });

  // GitLab may refuse an unindexed project without a reason; the agent still learns why.
  it('reports a project without embeddings when GitLab gives no reason', async () => {
    mockGet.mockRejectedValue(new GitLabApiError(422, '', 'GitLab API error: 422'));
    const failure = await structuredFailure({ action: 'semantic', project_id: 'g/p', search: 'x' });
    expect(failure).toMatchObject({ http_status: 422 });
    expect(failure.message).toBe(
      "Project 'g/p' cannot be searched semantically yet: it has no embeddings.",
    );
  });

  // A missing project is GitLab's ordinary 404, not the feature being unavailable.
  it('passes an ordinary project 404 through unchanged', async () => {
    const notFound = new GitLabApiError(404, '404 Project Not Found', 'GitLab API error: 404');
    mockGet.mockRejectedValue(notFound);
    await expect(
      tool.handler({ action: 'semantic', project_id: 'g/missing', search: 'x' }),
    ).rejects.toBe(notFound);
  });

  // GitLab rejects these with 400; the schema refuses them before any request.
  it.each(['/app', 'app/../secrets', '..'])('refuses directory_path %s', (directory_path) => {
    const parsed = BrowseSearchSchema.safeParse({
      action: 'semantic',
      project_id: 'g/p',
      search: 'x',
      directory_path,
    });
    expect(parsed.success).toBe(false);
  });

  it('refuses a query longer than GitLab accepts', () => {
    const parsed = BrowseSearchSchema.safeParse({
      action: 'semantic',
      project_id: 'g/p',
      search: 'x'.repeat(1001),
    });
    expect(parsed.success).toBe(false);
  });

  it('declares Premium and GitLab 18.11 for the semantic action', () => {
    expect(tool.requirements?.actions?.semantic).toMatchObject({
      tier: 'premium',
      minVersion: '18.11',
    });
  });
});

describe('browse_search work_items scope', () => {
  // The type filter reaches GitLab as type[] on the work_items scope.
  it('searches work items with a type filter', async () => {
    mockGet.mockResolvedValue([{ id: 1, iid: 3, type: 'TASK' }]);
    const result = await tool.handler({
      action: 'group',
      group_id: 'team',
      scope: 'work_items',
      search: 'login',
      work_item_types: ['task', 'epic'],
    });
    expect(mockGet).toHaveBeenCalledWith('groups/team/search', {
      query: expect.objectContaining({
        scope: 'work_items',
        search: 'login',
        type: ['task', 'epic'],
      }),
    });
    expect(result).toMatchObject({ group_id: 'team', scope: 'work_items', count: 1 });
  });

  // Before 18.11 GitLab has no such scope and no instance-wide work item listing;
  // issues are not relabelled as work items.
  it('refuses a global work_items search before GitLab 18.11', async () => {
    mockAtLeast.mockImplementation((version) => version !== '18.11');
    const failure = await structuredFailure({
      action: 'global',
      scope: 'work_items',
      search: 'x',
    });
    expect(failure).toMatchObject({ error_code: 'VERSION_RESTRICTED', required_version: '18.11' });
    expect(mockGet).not.toHaveBeenCalled();
    expect(mockRequest).not.toHaveBeenCalled();
  });

  // Before 18.11 a project's work items of every type come from its work item listing,
  // with the search's text, type, state and order applied by GitLab.
  it('searches a project through the work item listing before GitLab 18.11', async () => {
    mockAtLeast.mockImplementation((version) => version !== '18.11');
    mockRequest.mockResolvedValue({
      project: {
        id: 'gid://gitlab/Project/7',
        workItems: {
          nodes: [
            {
              id: 'gid://gitlab/WorkItem/41',
              iid: '3',
              title: 'Login fails',
              description: 'Steps',
              state: 'OPEN',
              confidential: false,
              workItemType: { name: 'Key Result' },
              createdAt: '2026-01-01T00:00:00Z',
              updatedAt: '2026-01-02T00:00:00Z',
              closedAt: null,
              webUrl: 'https://gitlab.example.com/g/p/-/work_items/3',
              project: { id: 'gid://gitlab/Project/7' },
              namespace: { id: 'gid://gitlab/Namespaces::ProjectNamespace/70' },
              reference: 'g/p#3',
            },
          ],
          pageInfo: { hasNextPage: false, endCursor: 'c1' },
        },
      },
    });

    const result = await tool.handler({
      action: 'project',
      project_id: 'g/p',
      scope: 'work_items',
      search: 'login',
      state: 'opened',
      work_item_types: ['task', 'key_result'],
      order_by: 'updated_at',
      sort: 'asc',
      per_page: 5,
    });

    expect(mockGet).not.toHaveBeenCalled();
    expect(mockRequest).toHaveBeenCalledTimes(1);
    const [document, variables] = mockRequest.mock.calls[0] as [DocumentNode, unknown];
    expect(print(document)).toContain('project(fullPath: $fullPath)');
    expect(print(document)).not.toContain('includeDescendants');
    expect(variables).toEqual({
      fullPath: 'g/p',
      search: 'login',
      types: ['TASK', 'KEY_RESULT'],
      state: 'opened',
      sort: 'UPDATED_ASC',
      confidential: undefined,
      first: 5,
      after: undefined,
    });
    expect(result).toEqual({
      project_id: 'g/p',
      scope: 'work_items',
      count: 1,
      results: [
        {
          id: 41,
          iid: 3,
          title: 'Login fails',
          description: 'Steps',
          state: 'opened',
          confidential: false,
          type: 'KEY_RESULT',
          created_at: '2026-01-01T00:00:00Z',
          updated_at: '2026-01-02T00:00:00Z',
          closed_at: null,
          web_url: 'https://gitlab.example.com/g/p/-/work_items/3',
          project_id: 7,
          references: { full: 'g/p#3' },
        },
      ],
    });
  });

  // A working scope keeps group search rows by their project, their group or their
  // reference; an emulated row carries the same owner fields as a search result.
  it('keeps the owner of each listed work item in the search result', async () => {
    mockAtLeast.mockImplementation((version) => version !== '18.11');
    mockRequest.mockResolvedValue({
      group: {
        id: 'gid://gitlab/Group/9',
        workItems: {
          nodes: [
            {
              id: 'gid://gitlab/WorkItem/5',
              iid: '6',
              title: 'Epic',
              state: 'OPEN',
              project: null,
              namespace: { id: 'gid://gitlab/Group/9' },
              reference: 'team&6',
            },
          ],
          pageInfo: { hasNextPage: false },
        },
      },
    });
    const result = (await tool.handler({
      action: 'group',
      group_id: 'team',
      scope: 'work_items',
      search: 'x',
    })) as { results: Array<Record<string, unknown>> };
    expect(print(mockRequest.mock.calls[0][0] as DocumentNode)).toContain('reference(full: true)');
    expect(result.results[0]).toMatchObject({ group_id: 9, references: { full: 'team&6' } });
    expect(result.results[0]).not.toHaveProperty('project_id');
  });

  // A group search covers subgroups and projects; a numeric id is resolved to the
  // full path GraphQL needs, and an offset page is reached through the cursors.
  it('searches a group with its descendants and walks to the requested page', async () => {
    mockAtLeast.mockImplementation((version) => version !== '18.11');
    mockGet.mockResolvedValue({ id: 9, full_path: 'team' });
    const page = (cursor: string | null, title: string) => ({
      group: {
        id: 'gid://gitlab/Group/9',
        workItems: {
          nodes: [{ id: 'gid://gitlab/WorkItem/1', iid: '1', title, state: 'CLOSED' }],
          pageInfo: { hasNextPage: cursor !== null, endCursor: cursor },
        },
      },
    });
    mockRequest
      .mockResolvedValueOnce(page('c1', 'first'))
      .mockResolvedValueOnce(page(null, 'second'));

    const result = (await tool.handler({
      action: 'group',
      group_id: '9',
      scope: 'work_items',
      search: 'x',
      state: 'merged',
      page: 2,
      per_page: 1,
    })) as { results: Array<{ title: string; state: string }> };

    expect(mockGet).toHaveBeenCalledWith('groups/9');
    expect(mockRequest).toHaveBeenCalledTimes(2);
    const [document, firstVars] = mockRequest.mock.calls[0] as [
      DocumentNode,
      Record<string, unknown>,
    ];
    expect(print(document)).toContain('includeDescendants: true');
    // GitLab's issuable finder reads merged as closed for work items.
    expect(firstVars).toMatchObject({ fullPath: 'team', state: 'closed', sort: 'CREATED_DESC' });
    expect(mockRequest.mock.calls[1][1]).toMatchObject({ after: 'c1' });
    expect(result.results).toEqual([expect.objectContaining({ title: 'second', state: 'closed' })]);
  });

  // A page past the end is empty, not the last page again.
  it('returns no work items for a page past the end of the listing', async () => {
    mockAtLeast.mockImplementation((version) => version !== '18.11');
    mockRequest.mockResolvedValue({
      project: {
        id: 'gid://gitlab/Project/7',
        workItems: {
          nodes: [{ id: 'gid://gitlab/WorkItem/1', iid: '1', title: 'a', state: 'OPEN' }],
          pageInfo: { hasNextPage: false },
        },
      },
    });
    const result = await tool.handler({
      action: 'project',
      project_id: 'g/p',
      scope: 'work_items',
      search: 'a',
      page: 3,
    });
    expect(mockRequest).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ count: 0, results: [] });
  });

  // GitLab answers no listing when work items are not enabled for the group: that is
  // not a search that found nothing.
  it('refuses a group whose work items GitLab does not list', async () => {
    mockAtLeast.mockImplementation((version) => version !== '18.11');
    mockRequest.mockResolvedValue({ group: { id: 'gid://gitlab/Group/9', workItems: null } });
    const failure = await structuredFailure({
      action: 'group',
      group_id: 'team',
      scope: 'work_items',
      search: 'x',
    });
    expect(failure).toMatchObject({ error_code: 'VERSION_RESTRICTED', required_version: '18.11' });
    expect(failure.message).toContain("does not list the work items of group 'team'");
  });

  // A listing without the confidentiality filter (GitLab 16.0) still lists each item's
  // confidentiality: the filter is applied to the listed items before the requested page
  // is cut, so page 2 holds the second confidential match, not the second listed item.
  it('filters confidentiality on the listed items when the listing lacks it', async () => {
    mockAtLeast.mockImplementation((version) => version !== '18.11');
    mockSupports.mockImplementation(
      (...args: Array<string | undefined>) => args.join('|') !== 'Project|workItems|confidential',
    );
    const item = (n: number, confidential: boolean) => ({
      id: `gid://gitlab/WorkItem/${n}`,
      iid: String(n),
      title: `item ${n}`,
      state: 'OPEN',
      confidential,
    });
    mockRequest
      .mockResolvedValueOnce({
        project: {
          id: 'gid://gitlab/Project/7',
          workItems: {
            nodes: [item(1, false), item(2, true), item(3, false)],
            pageInfo: { hasNextPage: true, endCursor: 'c1' },
          },
        },
      })
      .mockResolvedValueOnce({
        project: {
          id: 'gid://gitlab/Project/7',
          workItems: {
            nodes: [item(4, true), item(5, true)],
            pageInfo: { hasNextPage: false, endCursor: 'c2' },
          },
        },
      });

    const result = (await tool.handler({
      action: 'project',
      project_id: 'g/p',
      scope: 'work_items',
      search: 'x',
      confidential: true,
      page: 2,
      per_page: 1,
    })) as { count: number; results: Array<{ iid: number }> };

    const [document, variables] = mockRequest.mock.calls[0] as [
      DocumentNode,
      Record<string, unknown>,
    ];
    expect(print(document)).not.toContain('$confidential');
    expect(variables.confidential).toBeUndefined();
    expect(mockRequest.mock.calls[1][1]).toMatchObject({ after: 'c1' });
    expect(result).toMatchObject({ count: 1, results: [{ iid: 4 }] });
  });

  // The local filter reads a bounded number of listing pages and says when it stopped
  // short, so an incomplete page is not taken for the end of the matches.
  it('marks a locally filtered page partial when the bounded read ends first', async () => {
    mockAtLeast.mockImplementation((version) => version !== '18.11');
    mockSupports.mockImplementation(
      (...args: Array<string | undefined>) => args.join('|') !== 'Project|workItems|confidential',
    );
    mockRequest.mockResolvedValue({
      project: {
        id: 'gid://gitlab/Project/7',
        workItems: {
          nodes: [
            {
              id: 'gid://gitlab/WorkItem/1',
              iid: '1',
              title: 'a',
              state: 'OPEN',
              confidential: false,
            },
          ],
          pageInfo: { hasNextPage: true, endCursor: 'next' },
        },
      },
    });
    const result = await tool.handler({
      action: 'project',
      project_id: 'g/p',
      scope: 'work_items',
      search: 'a',
      confidential: true,
    });
    expect(mockRequest).toHaveBeenCalledTimes(10);
    expect(mockRequest.mock.calls[0][1]).toMatchObject({ first: 100 });
    expect(result).toMatchObject({ count: 0, results: [], partial: true });
  });

  // A deep offset page is reached through GitLab's largest listing pages within a request
  // bound, not one request per offset page; past the bound the answer says it stopped.
  it('reaches a deep offset page within the listing read bound', async () => {
    mockAtLeast.mockImplementation((version) => version !== '18.11');
    let next = 0;
    mockRequest.mockImplementation(async () => ({
      project: {
        id: 'gid://gitlab/Project/7',
        workItems: {
          nodes: Array.from({ length: 100 }, () => ({
            id: `gid://gitlab/WorkItem/${++next}`,
            iid: String(next),
            title: 't',
            state: 'OPEN',
          })),
          pageInfo: { hasNextPage: true, endCursor: `c${next}` },
        },
      },
    }));
    const reached = await tool.handler({
      action: 'project',
      project_id: 'g/p',
      scope: 'work_items',
      search: 'x',
      page: 1000,
      per_page: 1,
    });
    expect(mockRequest).toHaveBeenCalledTimes(10);
    expect(mockRequest.mock.calls[0][1]).toMatchObject({ first: 100 });
    expect(reached).toMatchObject({ count: 1, results: [{ iid: 1000 }] });
    expect(reached).not.toHaveProperty('partial');

    mockRequest.mockClear();
    next = 0;
    const beyond = await tool.handler({
      action: 'project',
      project_id: 'g/p',
      scope: 'work_items',
      search: 'x',
      page: 1001,
      per_page: 1,
    });
    expect(mockRequest).toHaveBeenCalledTimes(10);
    expect(beyond).toMatchObject({ count: 0, results: [], partial: true });
  });

  // GitLab may list fewer items than asked while more follow (items the account cannot
  // see are left out); the search page is filled from the next listing page.
  it('fills a search page from the next listing page after a short one', async () => {
    mockAtLeast.mockImplementation((version) => version !== '18.11');
    const page = (n: number, hasNextPage: boolean) => ({
      project: {
        id: 'gid://gitlab/Project/7',
        workItems: {
          nodes: [{ id: `gid://gitlab/WorkItem/${n}`, iid: String(n), title: 't', state: 'OPEN' }],
          pageInfo: { hasNextPage, endCursor: `c${n}` },
        },
      },
    });
    mockRequest.mockResolvedValueOnce(page(1, true)).mockResolvedValueOnce(page(2, false));
    const result = await tool.handler({
      action: 'project',
      project_id: 'g/p',
      scope: 'work_items',
      search: 'x',
      per_page: 2,
    });
    expect(mockRequest).toHaveBeenCalledTimes(2);
    expect(mockRequest.mock.calls[1][1]).toMatchObject({ after: 'c1', first: 2 });
    expect(result).toMatchObject({ count: 2, results: [{ iid: 1 }, { iid: 2 }] });
  });

  // The end of the listing ends a locally filtered read: a short page there is complete.
  it('answers a complete page when a locally filtered listing ends', async () => {
    mockAtLeast.mockImplementation((version) => version !== '18.11');
    mockSupports.mockImplementation(
      (...args: Array<string | undefined>) => args.join('|') !== 'Project|workItems|confidential',
    );
    mockRequest.mockResolvedValue({
      project: {
        id: 'gid://gitlab/Project/7',
        workItems: {
          nodes: [
            {
              id: 'gid://gitlab/WorkItem/1',
              iid: '1',
              title: 'a',
              state: 'OPEN',
              confidential: true,
            },
            {
              id: 'gid://gitlab/WorkItem/2',
              iid: '2',
              title: 'b',
              state: 'OPEN',
              confidential: false,
            },
          ],
          pageInfo: { hasNextPage: false, endCursor: 'end' },
        },
      },
    });
    const result = await tool.handler({
      action: 'project',
      project_id: 'g/p',
      scope: 'work_items',
      search: 'a',
      confidential: true,
    });
    expect(mockRequest).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      project_id: 'g/p',
      scope: 'work_items',
      count: 1,
      results: [expect.objectContaining({ iid: 1, confidential: true })],
    });
  });

  // A listing that filters confidentiality itself gets the filter as a query argument.
  it('passes confidentiality to a listing that filters it', async () => {
    mockAtLeast.mockImplementation((version) => version !== '18.11');
    mockRequest.mockResolvedValue({
      project: {
        id: 'gid://gitlab/Project/7',
        workItems: { nodes: [], pageInfo: { hasNextPage: false } },
      },
    });
    await tool.handler({
      action: 'project',
      project_id: 'g/p',
      scope: 'work_items',
      search: 'a',
      confidential: false,
      per_page: 7,
    });
    const [document, variables] = mockRequest.mock.calls[0] as [
      DocumentNode,
      Record<string, unknown>,
    ];
    expect(print(document)).toContain('confidential: $confidential');
    expect(variables).toMatchObject({ confidential: false, first: 7 });
  });

  // GraphQL takes a full path; a numeric project id is resolved through REST first.
  it('resolves a numeric project id to its full path', async () => {
    mockAtLeast.mockImplementation((version) => version !== '18.11');
    mockGet.mockResolvedValue({ id: 7, path_with_namespace: 'g/p' });
    mockRequest.mockResolvedValue({
      project: {
        id: 'gid://gitlab/Project/7',
        workItems: { nodes: [], pageInfo: { hasNextPage: false } },
      },
    });
    await tool.handler({ action: 'project', project_id: '7', scope: 'work_items', search: 'a' });
    expect(mockGet).toHaveBeenCalledWith('projects/7');
    expect(mockRequest.mock.calls[0][1]).toMatchObject({ fullPath: 'g/p' });
  });

  // GitLab answers a missing or inaccessible owner with null, not an error.
  it.each([
    ['project', { project_id: 'g/missing' }, "Project 'g/missing'"],
    ['group', { group_id: 'g/missing' }, "Group 'g/missing'"],
  ])('reports a %s GitLab does not find as not found', async (owner, target, named) => {
    mockAtLeast.mockImplementation((version) => version !== '18.11');
    mockRequest.mockResolvedValue({ [owner]: null });
    const failure = await structuredFailure({
      action: owner,
      ...target,
      scope: 'work_items',
      search: 'x',
    });
    expect(failure).toMatchObject({
      error_code: 'NOT_FOUND',
      http_status: 404,
      resource_type: owner,
      resource_id: 'g/missing',
    });
    expect(failure.message).toBe(`${named} was not found or is not accessible.`);
  });

  // A refusal names the detected version, or says it is unknown when it was not detected.
  it.each([
    ['an instance-wide search', { action: 'global' }],
    ['a listing without text search', { action: 'project', project_id: 'g/p' }],
  ])('refuses %s with an unknown instance version', async (_, target) => {
    mockAtLeast.mockImplementation((version) => version !== '18.11');
    mockSupports.mockReturnValue(false);
    mockCurrentInstance.mockReturnValueOnce(undefined);
    const failure = await structuredFailure({ ...target, scope: 'work_items', search: 'x' });
    expect(failure).toMatchObject({
      error_code: 'VERSION_RESTRICTED',
      detected_version: 'unknown',
    });
  });

  // A filter the instance's listing lacks would be dropped from the query; it is refused.
  it.each([
    ['a work item type', { work_item_types: ['ticket'] }, ['IssueType', 'TICKET']],
    ['the text search', {}, ['Project', 'workItems', 'search']],
  ])('refuses %s the listing cannot apply before any request', async (_, extra, missing) => {
    mockAtLeast.mockImplementation((version) => version !== '18.11');
    mockSupports.mockImplementation(
      (...args: Array<string | undefined>) => args.join('|') !== missing.join('|'),
    );
    const failure = await structuredFailure({
      action: 'project',
      project_id: 'g/p',
      scope: 'work_items',
      search: 'x',
      ...extra,
    });
    expect(failure).toMatchObject({ error_code: 'VERSION_RESTRICTED', required_version: '18.11' });
    expect(mockRequest).not.toHaveBeenCalled();
  });

  // A group listing without descendants would miss the projects a group search covers.
  it('refuses a group search when the listing cannot include descendants', async () => {
    mockAtLeast.mockImplementation((version) => version !== '18.11');
    mockSupports.mockImplementation(
      (...args: Array<string | undefined>) =>
        args.join('|') !== 'Group|workItems|includeDescendants',
    );
    const failure = await structuredFailure({
      action: 'group',
      group_id: 'team',
      scope: 'work_items',
      search: 'x',
    });
    expect(failure).toMatchObject({ error_code: 'VERSION_RESTRICTED', parameter: 'scope' });
    expect(mockRequest).not.toHaveBeenCalled();
  });

  // GitLab would silently ignore the type filter on another scope.
  it('refuses work_item_types on another scope', async () => {
    const failure = await structuredFailure({
      action: 'project',
      project_id: 'g/p',
      scope: 'issues',
      search: 'x',
      work_item_types: ['task'],
    });
    expect(failure).toMatchObject({ error_code: 'VALIDATION_ERROR' });
    expect(mockGet).not.toHaveBeenCalled();
  });
});

describe('browse_search scopes per action', () => {
  // GitLab's project search accepts none of these scopes.
  it.each(['projects', 'groups', 'snippet_titles'])('refuses project scope %s', (scope) => {
    const parsed = BrowseSearchSchema.safeParse({
      action: 'project',
      project_id: 'g/p',
      scope,
      search: 'x',
    });
    expect(parsed.success).toBe(false);
  });

  it('refuses snippet_titles in a group search', () => {
    const parsed = BrowseSearchSchema.safeParse({
      action: 'group',
      group_id: 'team',
      scope: 'snippet_titles',
      search: 'x',
    });
    expect(parsed.success).toBe(false);
  });

  // GitLab 19.4 added the groups scope; before that matching groups come from the listing,
  // which for a non-administrator lists only member groups unless all_available is set.
  it('lists matching accessible groups before GitLab 19.4', async () => {
    mockAtLeast.mockImplementation((version) => version !== '19.4');
    mockGet.mockResolvedValue([{ id: 5, full_path: 'team/api' }]);
    const result = await tool.handler({
      action: 'group',
      group_id: 'team',
      scope: 'groups',
      search: 'api',
      per_page: 10,
    });
    expect(mockGet).toHaveBeenCalledWith('groups/team/descendant_groups', {
      query: { search: 'api', all_available: true, page: undefined, per_page: 10 },
    });
    expect(result).toEqual({
      group_id: 'team',
      scope: 'groups',
      count: 1,
      results: [{ id: 5, full_path: 'team/api' }],
    });
  });

  // The listing orders by name, so a requested order is reported as not applied.
  it('marks a pre-19.4 groups search with an order as partial', async () => {
    mockAtLeast.mockImplementation((version) => version !== '19.4');
    mockGet.mockResolvedValue([]);
    const result = (await tool.handler({
      action: 'global',
      scope: 'groups',
      search: 'api',
      sort: 'asc',
    })) as Record<string, unknown>;
    expect(mockGet).toHaveBeenCalledWith('groups', {
      query: expect.objectContaining({ search: 'api', all_available: true }),
    });
    expect(result).toMatchObject({ scope: 'groups', partial: true });
  });

  it('uses the native groups search from GitLab 19.4', async () => {
    mockGet.mockResolvedValue([]);
    await tool.handler({ action: 'global', scope: 'groups', search: 'api' });
    expect(mockGet).toHaveBeenCalledWith('search', {
      query: expect.objectContaining({ scope: 'groups', search: 'api' }),
    });
  });
});
