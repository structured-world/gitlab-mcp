import { searchToolRegistry } from '../../../../src/entities/search/registry';
import { BrowseSearchSchema } from '../../../../src/entities/search/schema-readonly';
import { gitlab, GitLabApiError } from '../../../../src/utils/gitlab-api';
import { instanceAtLeast } from '../../../../src/entities/instance-version';
import { StructuredToolError } from '../../../../src/utils/error-handler';

jest.mock('../../../../src/utils/gitlab-api', () => {
  const actual = jest.requireActual('../../../../src/utils/gitlab-api');
  return { ...actual, gitlab: { get: jest.fn() } };
});

jest.mock('../../../../src/entities/instance-version', () => ({
  instanceAtLeast: jest.fn(() => true),
  currentInstance: jest.fn(() => ({ version: '18.10.0', tier: 'ultimate' })),
}));

jest.mock('../../../../src/config', () => ({
  isActionDenied: jest.fn(() => false),
}));

const mockGet = gitlab.get as jest.Mock;
const mockAtLeast = instanceAtLeast as jest.MockedFunction<typeof instanceAtLeast>;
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

  // Before 18.11 GitLab has no such scope; issues are not relabelled as work items.
  it('refuses work_items before GitLab 18.11 without searching issues instead', async () => {
    mockAtLeast.mockImplementation((version) => version !== '18.11');
    const failure = await structuredFailure({
      action: 'global',
      scope: 'work_items',
      search: 'x',
    });
    expect(failure).toMatchObject({ error_code: 'VERSION_RESTRICTED', required_version: '18.11' });
    expect(mockGet).not.toHaveBeenCalled();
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
