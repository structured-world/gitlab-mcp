import {
  coreToolRegistry,
  getCoreReadOnlyToolNames,
  getCoreToolDefinitions,
  getFilteredCoreTools,
} from '../../../../src/entities/core/registry';
import { enhancedFetch } from '../../../../src/utils/fetch';
import { smartUserSearch } from '../../../../src/utils/smart-user-search';
import { isActionDenied } from '../../../../src/config';
import { ConnectionManager } from '../../../../src/services/ConnectionManager';
import type { GitLabInstanceInfo } from '../../../../src/services/GitLabVersionDetector';

// Mock the fetch function to avoid actual API calls
jest.mock('../../../../src/utils/fetch', () => ({
  enhancedFetch: jest.fn(),
}));

// Mock smart user search
jest.mock('../../../../src/utils/smart-user-search', () => ({
  // fetchUsers stays real: it goes through the mocked enhancedFetch.
  ...jest.requireActual('../../../../src/utils/smart-user-search'),
  smartUserSearch: jest.fn(),
}));

// Mock config module
jest.mock('../../../../src/config', () => ({
  isActionDenied: jest.fn(() => false),
}));

const mockEnhancedFetch = enhancedFetch as jest.MockedFunction<typeof enhancedFetch>;
const mockSmartUserSearch = smartUserSearch as jest.MockedFunction<typeof smartUserSearch>;

/** Queue an ok JSON response for the next enhancedFetch call. */
const okJson = (payload: unknown) =>
  ({ ok: true, status: 200, json: jest.fn().mockResolvedValue(payload) }) as unknown as Response;
const mockIsActionDenied = isActionDenied as jest.MockedFunction<typeof isActionDenied>;

/** Run browse_projects `list` with the given args and return the fetched URL. */
async function browseProjectsListUrl(args: Record<string, unknown>): Promise<string> {
  mockEnhancedFetch.mockResolvedValueOnce(okJson([{ id: 1, name: 'project1' }]));
  const tool = coreToolRegistry.get('browse_projects');
  await tool!.handler({ action: 'list', ...args });
  return mockEnhancedFetch.mock.calls[0][0];
}

/** Same as {@link browseProjectsListUrl} but with a mocked detected instance version. */
async function browseProjectsListUrlAtVersion(
  args: Record<string, unknown>,
  version: string,
): Promise<string> {
  const spy = jest
    .spyOn(ConnectionManager.getInstance(), 'getInstanceInfo')
    .mockReturnValue({ version, tier: 'free' } as GitLabInstanceInfo);
  try {
    return await browseProjectsListUrl(args);
  } finally {
    spy.mockRestore();
  }
}

// Mock environment variables
const originalEnv = process.env;

beforeAll(() => {
  process.env = {
    ...originalEnv,
    GITLAB_API_URL: 'https://gitlab.example.com',
    GITLAB_TOKEN: 'test-token-12345',
  };
});

afterAll(() => {
  process.env = originalEnv;
});

beforeEach(() => {
  jest.clearAllMocks();
  jest.resetAllMocks();
  mockEnhancedFetch.mockReset();
});

describe('Core Registry', () => {
  describe('Registry Structure', () => {
    it('should be a Map instance', () => {
      expect(coreToolRegistry instanceof Map).toBe(true);
    });

    it('should contain expected consolidated tools', () => {
      const toolNames = Array.from(coreToolRegistry.keys());

      // Consolidated read-only (browse) tools
      expect(toolNames).toContain('browse_projects');
      expect(toolNames).toContain('browse_namespaces');
      expect(toolNames).toContain('browse_commits');
      expect(toolNames).toContain('browse_events');
      expect(toolNames).toContain('browse_users');
      expect(toolNames).toContain('browse_todos');

      // Consolidated write (manage) tools
      expect(toolNames).toContain('manage_project');
      expect(toolNames).toContain('manage_namespace');
      expect(toolNames).toContain('manage_todos');
    });

    it('should have tools with valid structure', () => {
      for (const [toolName, tool] of coreToolRegistry) {
        expect(tool).toHaveProperty('name', toolName);
        expect(tool).toHaveProperty('description');
        expect(tool).toHaveProperty('inputSchema');
        expect(tool).toHaveProperty('handler');
        expect(typeof tool.description).toBe('string');
        expect(typeof tool.handler).toBe('function');
        expect(tool.description.length).toBeGreaterThan(0);
      }
    });

    it('should have unique tool names', () => {
      const toolNames = Array.from(coreToolRegistry.keys());
      const uniqueNames = new Set(toolNames);

      expect(toolNames.length).toBe(uniqueNames.size);
    });

    it('should have substantial number of tools', () => {
      expect(coreToolRegistry.size).toBeGreaterThanOrEqual(9);
    });
  });

  describe('Tool Definitions', () => {
    it('should have proper browse_projects tool', () => {
      const tool = coreToolRegistry.get('browse_projects');

      expect(tool).toBeDefined();
      expect(tool?.name).toBe('browse_projects');
      expect(tool?.description).toContain('projects');
      expect(tool?.inputSchema).toBeDefined();
    });

    it('should have proper browse_namespaces tool', () => {
      const tool = coreToolRegistry.get('browse_namespaces');

      expect(tool).toBeDefined();
      expect(tool?.name).toBe('browse_namespaces');
      expect(tool?.description).toContain('namespaces');
      expect(tool?.inputSchema).toBeDefined();
    });

    it('should have proper browse_commits tool', () => {
      const tool = coreToolRegistry.get('browse_commits');

      expect(tool).toBeDefined();
      expect(tool?.name).toBe('browse_commits');
      expect(tool?.description).toContain('commit');
      expect(tool?.inputSchema).toBeDefined();
    });

    it('should have proper browse_events tool', () => {
      const tool = coreToolRegistry.get('browse_events');

      expect(tool).toBeDefined();
      expect(tool?.name).toBe('browse_events');
      expect(tool?.description).toContain('activity');
      expect(tool?.inputSchema).toBeDefined();
    });

    it('should have proper manage_project tool', () => {
      const tool = coreToolRegistry.get('manage_project');

      expect(tool).toBeDefined();
      expect(tool?.name).toBe('manage_project');
      expect(tool?.inputSchema).toBeDefined();
    });

    it('should have proper browse_users tool', () => {
      const tool = coreToolRegistry.get('browse_users');

      expect(tool).toBeDefined();
      expect(tool?.name).toBe('browse_users');
      expect(tool?.inputSchema).toBeDefined();
    });

    it('should have proper browse_todos tool', () => {
      const tool = coreToolRegistry.get('browse_todos');

      expect(tool).toBeDefined();
      expect(tool?.name).toBe('browse_todos');
      expect(tool?.inputSchema).toBeDefined();
    });

    it('should have proper manage_todos tool', () => {
      const tool = coreToolRegistry.get('manage_todos');

      expect(tool).toBeDefined();
      expect(tool?.name).toBe('manage_todos');
      expect(tool?.description).toContain('todo');
      expect(tool?.inputSchema).toBeDefined();
    });
  });

  describe('Read-Only Tools Function', () => {
    it('should return an array of read-only tool names', () => {
      const readOnlyTools = getCoreReadOnlyToolNames();

      expect(Array.isArray(readOnlyTools)).toBe(true);
      expect(readOnlyTools.length).toBeGreaterThan(0);
    });

    it('should include expected read-only tools', () => {
      const readOnlyTools = getCoreReadOnlyToolNames();

      // Consolidated browse (read-only) tools
      expect(readOnlyTools).toContain('browse_projects');
      expect(readOnlyTools).toContain('browse_namespaces');
      expect(readOnlyTools).toContain('browse_commits');
      expect(readOnlyTools).toContain('browse_events');
      expect(readOnlyTools).toContain('browse_users');
      expect(readOnlyTools).toContain('browse_todos');
    });

    it('should not include write tools', () => {
      const readOnlyTools = getCoreReadOnlyToolNames();

      expect(readOnlyTools).not.toContain('manage_project');
      expect(readOnlyTools).not.toContain('manage_namespace');
      expect(readOnlyTools).not.toContain('manage_todos');
    });

    it('should return tools that exist in the registry', () => {
      const readOnlyTools = getCoreReadOnlyToolNames();
      const registryKeys = Array.from(coreToolRegistry.keys());

      for (const toolName of readOnlyTools) {
        expect(registryKeys).toContain(toolName);
      }
    });
  });

  describe('Core Tool Definitions Function', () => {
    it('should return an array of tool definitions', () => {
      const definitions = getCoreToolDefinitions();

      expect(Array.isArray(definitions)).toBe(true);
      expect(definitions.length).toBe(coreToolRegistry.size);
    });

    it('should return all tools from registry', () => {
      const definitions = getCoreToolDefinitions();
      const registrySize = coreToolRegistry.size;

      expect(definitions.length).toBe(registrySize);
    });

    it('should return tool definitions with proper structure', () => {
      const definitions = getCoreToolDefinitions();

      for (const definition of definitions) {
        expect(definition).toHaveProperty('name');
        expect(definition).toHaveProperty('description');
        expect(definition).toHaveProperty('inputSchema');
        expect(definition).toHaveProperty('handler');
      }
    });
  });

  describe('Filtered Core Tools Function', () => {
    it('should return all tools in normal mode', () => {
      const allTools = getFilteredCoreTools(false);
      const allDefinitions = getCoreToolDefinitions();

      expect(allTools.length).toBe(allDefinitions.length);
    });

    it('should return only read-only tools in read-only mode', () => {
      const readOnlyTools = getFilteredCoreTools(true);
      const readOnlyNames = getCoreReadOnlyToolNames();

      expect(readOnlyTools.length).toBe(readOnlyNames.length);
    });

    it('should filter tools correctly in read-only mode', () => {
      const readOnlyTools = getFilteredCoreTools(true);
      const readOnlyNames = getCoreReadOnlyToolNames();

      for (const tool of readOnlyTools) {
        expect(readOnlyNames).toContain(tool.name);
      }
    });

    it('should not include write tools in read-only mode', () => {
      const readOnlyTools = getFilteredCoreTools(true);
      const writeTools = ['manage_project', 'manage_namespace', 'manage_todos'];

      for (const tool of readOnlyTools) {
        expect(writeTools).not.toContain(tool.name);
      }
    });
  });

  describe('Tool Handlers', () => {
    it('should have handlers that are async functions', () => {
      for (const [, tool] of coreToolRegistry) {
        expect(tool.handler.constructor.name).toBe('AsyncFunction');
      }
    });

    it('should have handlers that accept arguments', () => {
      for (const [, tool] of coreToolRegistry) {
        expect(tool.handler.length).toBe(1); // Should accept one argument
      }
    });
  });

  describe('Registry Consistency', () => {
    it('should have all expected essential tools', () => {
      const essentialTools = [
        // Browse (read-only) tools
        'browse_projects',
        'browse_namespaces',
        'browse_commits',
        'browse_events',
        'browse_users',
        'browse_todos',
        // Manage (write) tools
        'manage_project',
        'manage_namespace',
        'manage_todos',
      ];

      for (const toolName of essentialTools) {
        expect(coreToolRegistry.has(toolName)).toBe(true);
      }
    });

    it('should have consistent tool count between functions', () => {
      const allDefinitions = getCoreToolDefinitions();
      const readOnlyNames = getCoreReadOnlyToolNames();
      const readOnlyTools = getFilteredCoreTools(true);

      expect(readOnlyTools.length).toBe(readOnlyNames.length);
      expect(allDefinitions.length).toBe(coreToolRegistry.size);
      expect(allDefinitions.length).toBeGreaterThan(readOnlyNames.length);
    });

    it('should have more tools than just read-only ones', () => {
      const totalTools = coreToolRegistry.size;
      const readOnlyCount = getCoreReadOnlyToolNames().length;

      expect(totalTools).toBeGreaterThan(readOnlyCount);
    });
  });

  describe('Tool Input Schemas', () => {
    it('should have valid JSON schema structure for all tools', () => {
      for (const [, tool] of coreToolRegistry) {
        expect(tool.inputSchema).toBeDefined();
        expect(typeof tool.inputSchema).toBe('object');
        // Schema can have either "type" (regular object) or "oneOf" (discriminated union)
        const schema = tool.inputSchema;
        const hasValidStructure = 'type' in schema || 'oneOf' in schema;
        expect(hasValidStructure).toBe(true);
      }
    });

    it('should have consistent schema format', () => {
      for (const [toolName, tool] of coreToolRegistry) {
        expect(tool.inputSchema).toBeDefined();

        // Schema should be an object with type or oneOf property (discriminated unions use oneOf)
        if (typeof tool.inputSchema === 'object' && tool.inputSchema !== null) {
          const schema = tool.inputSchema;
          const hasValidStructure = 'type' in schema || 'oneOf' in schema;
          expect(hasValidStructure).toBe(true);
        } else {
          throw new Error(`Tool ${toolName} has invalid inputSchema type`);
        }
      }
    });
  });

  describe('Handler Tests', () => {
    describe('browse_projects Handler', () => {
      it('should search projects with action: search', async () => {
        const mockApiResponse = [
          {
            id: 1,
            name: 'test-project',
            path_with_namespace: 'group/test-project',
            description: 'A test project',
          },
        ];

        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: jest.fn().mockResolvedValue(mockApiResponse),
        } as any);

        const tool = coreToolRegistry.get('browse_projects');
        expect(tool).toBeDefined();

        const result = await tool!.handler({ action: 'search', q: 'test' });

        const calledUrl = mockEnhancedFetch.mock.calls[0][0];
        expect(calledUrl).toContain('/api/v4/projects?');
        expect(calledUrl).toContain('search=test');
        expect(calledUrl).toContain('active=true');

        expect(result).toEqual(mockApiResponse);
      });

      it('should list projects with action: list', async () => {
        const mockApiResponse = [
          { id: 1, name: 'project1' },
          { id: 2, name: 'project2' },
        ];

        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: jest.fn().mockResolvedValue(mockApiResponse),
        } as any);

        const tool = coreToolRegistry.get('browse_projects');
        const result = await tool!.handler({ action: 'list' });

        const calledUrl = mockEnhancedFetch.mock.calls[0][0];
        expect(calledUrl).toContain('/api/v4/projects?');
        expect(calledUrl).toContain('active=true');

        expect(result).toEqual(mockApiResponse);
      });

      it('should list pending-delete projects with include_deleted', async () => {
        mockEnhancedFetch.mockResolvedValueOnce(okJson([{ id: 9, name: 'deleted-project' }]));

        const tool = coreToolRegistry.get('browse_projects');
        await tool!.handler({ action: 'list', include_deleted: true });

        const calledUrl = mockEnhancedFetch.mock.calls[0][0];
        expect(calledUrl).toContain('include_pending_delete=true');
        // active=true would filter the deleted projects back out, so it must not be sent.
        expect(calledUrl).not.toContain('active=true');
      });

      it('should filter by marked_for_deletion_on date', async () => {
        mockEnhancedFetch.mockResolvedValueOnce(okJson([{ id: 9, name: 'purging-project' }]));

        const tool = coreToolRegistry.get('browse_projects');
        await tool!.handler({
          action: 'list',
          include_deleted: true,
          marked_for_deletion_on: '2026-06-10',
        });

        const calledUrl = mockEnhancedFetch.mock.calls[0][0];
        expect(calledUrl).toContain('marked_for_deletion_on=2026-06-10');
        expect(calledUrl).toContain('include_pending_delete=true');
      });

      it('should reject a malformed marked_for_deletion_on value at schema parse', async () => {
        const tool = coreToolRegistry.get('browse_projects');
        await expect(
          tool!.handler({ action: 'list', marked_for_deletion_on: '06/10/2026' }),
        ).rejects.toThrow();
        expect(mockEnhancedFetch).not.toHaveBeenCalled();
      });

      it('gates marked_for_deletion_on behind the Premium tier (17.1+)', () => {
        // Declarative parameter requirement; the registry strips it on lower
        // tiers/older versions via the shared getRestrictedParameters machinery.
        const tool = coreToolRegistry.get('browse_projects');
        expect(tool!.requirements?.parameters?.marked_for_deletion_on).toEqual({
          tier: 'premium',
          minVersion: '17.1',
        });
      });

      it('sends the native active filter on GitLab 18.5+ (active=false)', async () => {
        // Version unknown / uninitialised fails open to the native parameter,
        // so the explicit active=false must reach the API verbatim.
        const url = await browseProjectsListUrl({ active: false });
        expect(url).toContain('active=false');
        expect(url).not.toContain('archived=');
      });

      it('falls back to the archived filter on GitLab below 18.5', async () => {
        // active=true => archived=false, sent server-side so pagination stays correct.
        const url = await browseProjectsListUrlAtVersion({ active: true }, '18.0.0');
        expect(url).toContain('archived=false');
        expect(url).not.toContain('active=');
      });

      it('translates active=false to archived=true on GitLab below 18.5', async () => {
        const url = await browseProjectsListUrlAtVersion({ active: false }, '18.0.0');
        expect(url).toContain('archived=true');
        expect(url).not.toContain('active=');
      });

      it('applies the active filter to group-scoped listing', async () => {
        const url = await browseProjectsListUrl({ group_id: 'my-group', active: true });
        expect(url).toContain('/api/v4/groups/my-group/projects?');
        expect(url).toContain('active=true');
      });

      it('translates active for group listings below 18.8, where the group endpoint lacks it', async () => {
        // GET /groups/:id/projects gained `active` in 18.8, three releases after
        // GET /projects; in between it is ignored, so it must become `archived`.
        const url = await browseProjectsListUrlAtVersion(
          { group_id: 'my-group', active: true },
          '18.6.0',
        );
        expect(url).toContain('/api/v4/groups/my-group/projects?');
        expect(url).toContain('archived=false');
        expect(url).not.toContain('active=');
      });

      it('sends the native active filter to group listings from 18.8', async () => {
        const url = await browseProjectsListUrlAtVersion(
          { group_id: 'my-group', active: true },
          '18.8.0',
        );
        expect(url).toContain('active=true');
        expect(url).not.toContain('archived=');
      });

      it('keeps the historical active=true default when active is omitted', async () => {
        // Default listing on a sub-18.5 instance must NOT switch to the archived
        // translation; the implicit default is unchanged to avoid a regression.
        const url = await browseProjectsListUrlAtVersion({}, '18.0.0');
        expect(url).toContain('active=true');
        expect(url).not.toContain('archived=');
      });

      it('lets active override archived when both are passed on GitLab 18.5+', async () => {
        // Native path: sending both active and archived makes precedence ambiguous.
        // active must win, so the conflicting archived param is dropped.
        const url = await browseProjectsListUrl({ active: false, archived: false });
        expect(url).toContain('active=false');
        expect(url).not.toContain('archived=');
      });

      it('lets active override archived on GitLab below 18.5', async () => {
        // Fallback path: active=true => archived=false, overriding an explicit
        // archived=true, and no stray active param is sent.
        const url = await browseProjectsListUrlAtVersion(
          { active: true, archived: true },
          '18.0.0',
        );
        expect(url).toContain('archived=false');
        expect(url).not.toContain('active=');
      });

      it('should get project with action: get', async () => {
        const mockApiResponse = {
          id: 123,
          name: 'my-project',
          path_with_namespace: 'group/my-project',
        };

        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: jest.fn().mockResolvedValue(mockApiResponse),
        } as any);

        const tool = coreToolRegistry.get('browse_projects');
        const result = await tool!.handler({ action: 'get', project_id: '123' });

        expect(mockEnhancedFetch).toHaveBeenCalledWith(
          'https://gitlab.example.com/api/v4/projects/123?',
        );

        expect(result).toEqual(mockApiResponse);
      });

      it('should handle empty results', async () => {
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: jest.fn().mockResolvedValue([]),
        } as any);

        const tool = coreToolRegistry.get('browse_projects');
        const result = await tool!.handler({ action: 'search', q: 'nonexistent' });

        expect(result).toEqual([]);
      });

      it('should handle API errors gracefully', async () => {
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: false,
          status: 401,
          statusText: 'Unauthorized',
        } as any);

        const tool = coreToolRegistry.get('browse_projects');

        await expect(tool!.handler({ action: 'search', q: 'test' })).rejects.toThrow(
          'GitLab API error: 401 Unauthorized',
        );
      });

      it('should pass through search parameters correctly', async () => {
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: jest.fn().mockResolvedValue([]),
        } as any);

        const tool = coreToolRegistry.get('browse_projects');
        await tool!.handler({
          action: 'search',
          with_programming_language: 'javascript',
          order_by: 'updated_at',
          sort: 'desc',
        });

        const calledUrl = mockEnhancedFetch.mock.calls[0][0];
        expect(calledUrl).toContain('with_programming_language=javascript');
        expect(calledUrl).toContain('order_by=updated_at');
        expect(calledUrl).toContain('sort=desc');
      });

      it('should parse topic: operator and properly URL-encode spaces in search query', async () => {
        // Test: topic: operator parsing AND space handling in search queries
        // Edge case: "topic:devops test project" contains:
        //   1. topic: operator that should be extracted to separate param
        //   2. Space in remaining search text that must be properly encoded
        // Why this matters: Incorrect encoding breaks GitLab API search functionality
        // URLSearchParams encodes spaces as + (x-www-form-urlencoded standard)
        // GitLab API accepts both + and %20 for spaces
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: jest.fn().mockResolvedValue([]),
        } as any);

        const tool = coreToolRegistry.get('browse_projects');
        await tool!.handler({ action: 'search', q: 'topic:devops test project' });

        const calledUrl = mockEnhancedFetch.mock.calls[0][0];
        // topic: operator should be extracted to separate query param
        expect(calledUrl).toContain('topic=devops');
        // Space in "test project" should be encoded as + (URLSearchParams standard)
        // NOT as %2B (which would be double-encoding if we manually added + before URLSearchParams)
        expect(calledUrl).toContain('search=test+project');
      });

      it('should properly encode special characters like + in search query', async () => {
        // Test: Literal + character in search query
        // Edge case: "C++ programming" contains a literal + that must be encoded as %2B
        // Why this matters: + has special meaning in URLs (space), so literal + must be escaped
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: jest.fn().mockResolvedValue([]),
        } as any);

        const tool = coreToolRegistry.get('browse_projects');
        await tool!.handler({ action: 'search', q: 'C++ programming' });

        const calledUrl = mockEnhancedFetch.mock.calls[0][0];
        // Literal + should be encoded as %2B, space as +
        // "C++ programming" -> "C%2B%2B+programming"
        expect(calledUrl).toContain('search=C%2B%2B+programming');
      });
    });

    describe('manage_project Handler', () => {
      it('should create repository with action: create', async () => {
        // The caller's own namespace, then the free project path
        mockEnhancedFetch.mockResolvedValueOnce(okJson({ username: 'alice' }));
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: false,
          status: 404,
        } as any);

        // Mock project creation
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          status: 201,
          json: jest.fn().mockResolvedValue({
            id: 1000,
            name: 'new-repo',
            web_url: 'https://gitlab.example.com/current-user/new-repo',
          }),
        } as any);

        const tool = coreToolRegistry.get('manage_project');
        const result = await tool!.handler({
          action: 'create',
          name: 'new-repo',
          description: 'A new repository',
          visibility: 'private',
        });

        expect(mockEnhancedFetch).toHaveBeenCalledTimes(3);
        expect(result).toMatchObject({
          id: 1000,
          name: 'new-repo',
        });
      });

      it('should fork repository with action: fork', async () => {
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          status: 201,
          json: jest.fn().mockResolvedValue({
            id: 2000,
            name: 'forked-repo',
            forked_from_project: { id: 1000, name: 'original-repo' },
          }),
        } as any);

        const tool = coreToolRegistry.get('manage_project');
        const result = await tool!.handler({
          action: 'fork',
          project_id: '1000',
          namespace: 'my-group',
        });

        expect(mockEnhancedFetch).toHaveBeenCalledWith(
          'https://gitlab.example.com/api/v4/projects/1000/fork',
          expect.objectContaining({
            method: 'POST',
          }),
        );

        expect(result).toMatchObject({
          id: 2000,
          name: 'forked-repo',
        });
      });
    });

    describe('browse_todos Handler', () => {
      it('should list todos with no filters (default behavior)', async () => {
        // Test: Default list todos call with no filters
        // Why this matters: Verifies basic API endpoint is correct when no filters applied
        // Edge case: Schema has default per_page=20, so that's always included
        const mockApiResponse = [
          { id: 1, action_name: 'assigned', target_type: 'Issue', state: 'pending' },
          { id: 2, action_name: 'mentioned', target_type: 'MergeRequest', state: 'pending' },
        ];

        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: jest.fn().mockResolvedValue(mockApiResponse),
        } as any);

        const tool = coreToolRegistry.get('browse_todos');
        const result = await tool!.handler({ action: 'list' });

        const calledUrl = mockEnhancedFetch.mock.calls[0][0];
        // per_page has a default value in schema, so it's always included
        expect(calledUrl).toContain('/api/v4/todos?');
        expect(calledUrl).toContain('per_page=20');
        expect(result).toEqual(mockApiResponse);
      });

      it('should filter todos by state parameter', async () => {
        // Test: Filter by state=pending vs state=done
        // Edge case: Ensures state filter is properly passed to API
        // Why this matters: Users need to see only active or only completed todos
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: jest.fn().mockResolvedValue([{ id: 1, state: 'pending' }]),
        } as any);

        const tool = coreToolRegistry.get('browse_todos');
        await tool!.handler({ action: 'list', state: 'pending' });

        const calledUrl = mockEnhancedFetch.mock.calls[0][0];
        expect(calledUrl).toContain('state=pending');
      });

      it('should filter todos by todo_action type', async () => {
        // Test: Filter by specific action types (assigned, mentioned, review_requested, etc.)
        // Why this matters: Users may want to see only review requests or only mentions
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: jest.fn().mockResolvedValue([]),
        } as any);

        const tool = coreToolRegistry.get('browse_todos');
        await tool!.handler({ action: 'list', todo_action: 'review_requested' });

        const calledUrl = mockEnhancedFetch.mock.calls[0][0];
        expect(calledUrl).toContain('action=review_requested');
      });

      it('should filter todos by target type (Issue, MergeRequest, etc.)', async () => {
        // Test: Filter by target_type to see only Issue todos or only MR todos
        // Edge case: type parameter contains special characters like DesignManagement::Design
        // Why this matters: Users filtering by specific resource types
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: jest.fn().mockResolvedValue([]),
        } as any);

        const tool = coreToolRegistry.get('browse_todos');
        await tool!.handler({ action: 'list', type: 'MergeRequest' });

        const calledUrl = mockEnhancedFetch.mock.calls[0][0];
        expect(calledUrl).toContain('type=MergeRequest');
      });

      it('should combine multiple filter parameters correctly', async () => {
        // Test: Multiple filters combined (state + action + type)
        // Why this matters: Real-world usage often involves multiple filters
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: jest.fn().mockResolvedValue([]),
        } as any);

        const tool = coreToolRegistry.get('browse_todos');
        await tool!.handler({
          action: 'list',
          state: 'pending',
          todo_action: 'assigned',
          type: 'Issue',
          per_page: 50,
        });

        const calledUrl = mockEnhancedFetch.mock.calls[0][0];
        expect(calledUrl).toContain('state=pending');
        expect(calledUrl).toContain('action=assigned');
        expect(calledUrl).toContain('type=Issue');
        expect(calledUrl).toContain('per_page=50');
      });

      it('should handle pagination parameters', async () => {
        // Test: Pagination with page and per_page parameters
        // Why this matters: Large todo lists need proper pagination
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: jest.fn().mockResolvedValue([]),
        } as any);

        const tool = coreToolRegistry.get('browse_todos');
        await tool!.handler({ action: 'list', page: 2, per_page: 20 });

        const calledUrl = mockEnhancedFetch.mock.calls[0][0];
        expect(calledUrl).toContain('page=2');
        expect(calledUrl).toContain('per_page=20');
      });

      it('should throw error on API failure', async () => {
        // Test: Proper error handling when GitLab API returns error
        // Why this matters: Users need clear error messages on API failures
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: false,
          status: 401,
          statusText: 'Unauthorized',
        } as any);

        const tool = coreToolRegistry.get('browse_todos');
        await expect(tool!.handler({ action: 'list' })).rejects.toThrow(
          'GitLab API error: 401 Unauthorized',
        );
      });

      it('should throw when browse_todos action is denied', async () => {
        mockIsActionDenied.mockReturnValueOnce(true);

        const tool = coreToolRegistry.get('browse_todos');
        await expect(tool!.handler({ action: 'list' })).rejects.toThrow(
          "Action 'list' is not allowed for browse_todos tool",
        );
      });
    });

    describe('browse_namespaces Handler', () => {
      it('should list namespaces with action: list', async () => {
        // Test: List namespaces with no filters (default behavior)
        // Why this matters: Basic namespace discovery for project creation
        const mockApiResponse = [
          { id: 1, name: 'my-group', path: 'my-group', kind: 'group' },
          { id: 2, name: 'my-user', path: 'my-user', kind: 'user' },
        ];

        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: jest.fn().mockResolvedValue(mockApiResponse),
        } as any);

        const tool = coreToolRegistry.get('browse_namespaces');
        const result = await tool!.handler({ action: 'list' });

        const calledUrl = mockEnhancedFetch.mock.calls[0][0];
        expect(calledUrl).toContain('/api/v4/namespaces?');
        expect(result).toEqual(mockApiResponse);
      });

      it('should list namespaces with search filter', async () => {
        // Test: Filter namespaces by search query
        // Why this matters: Finding specific namespace for project creation
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: jest.fn().mockResolvedValue([{ id: 1, name: 'test-group', path: 'test-group' }]),
        } as any);

        const tool = coreToolRegistry.get('browse_namespaces');
        await tool!.handler({ action: 'list', search: 'test' });

        const calledUrl = mockEnhancedFetch.mock.calls[0][0];
        expect(calledUrl).toContain('search=test');
      });

      it('should list namespaces with all optional parameters', async () => {
        // Test: All optional params (owned_only, top_level_only, with_statistics, min_access_level)
        // Why this matters: Advanced filtering for namespace discovery
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: jest.fn().mockResolvedValue([]),
        } as any);

        const tool = coreToolRegistry.get('browse_namespaces');
        await tool!.handler({
          action: 'list',
          owned_only: true,
          top_level_only: true,
          with_statistics: true,
          min_access_level: 40,
          per_page: 50,
          page: 2,
        });

        const calledUrl = mockEnhancedFetch.mock.calls[0][0];
        expect(calledUrl).toContain('owned_only=true');
        expect(calledUrl).toContain('top_level_only=true');
        expect(calledUrl).toContain('with_statistics=true');
        expect(calledUrl).toContain('min_access_level=40');
        expect(calledUrl).toContain('per_page=50');
        expect(calledUrl).toContain('page=2');
      });

      it('should get specific namespace with action: get', async () => {
        // Test: Get namespace by ID or path
        // Why this matters: Retrieve full namespace details for project operations
        const mockApiResponse = {
          id: 123,
          name: 'my-group',
          path: 'my-group',
          full_path: 'my-group',
          kind: 'group',
        };

        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: jest.fn().mockResolvedValue(mockApiResponse),
        } as any);

        const tool = coreToolRegistry.get('browse_namespaces');
        const result = await tool!.handler({ action: 'get', namespace_id: 'my-group' });

        const calledUrl = mockEnhancedFetch.mock.calls[0][0];
        expect(calledUrl).toContain('/api/v4/namespaces/my-group');
        expect(result).toEqual(mockApiResponse);
      });

      it('should verify namespace exists with action: verify (found)', async () => {
        // Test: Verify namespace exists and is accessible (success case)
        // Why this matters: Check namespace availability before creating projects
        const mockApiResponse = { id: 123, name: 'existing-group', path: 'existing-group' };

        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: jest.fn().mockResolvedValue(mockApiResponse),
        } as any);

        const tool = coreToolRegistry.get('browse_namespaces');
        const result = await tool!.handler({ action: 'verify', namespace_id: 'existing-group' });

        expect(result).toMatchObject({
          exists: true,
          status: 200,
          namespace: 'existing-group',
          data: mockApiResponse,
        });
      });

      it('should verify namespace exists with action: verify (not found)', async () => {
        // Test: Verify namespace that does not exist (404 case)
        // Why this matters: Returns structured response even for non-existent namespaces
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: false,
          status: 404,
          statusText: 'Not Found',
        } as any);

        const tool = coreToolRegistry.get('browse_namespaces');
        const result = await tool!.handler({ action: 'verify', namespace_id: 'nonexistent' });

        expect(result).toMatchObject({
          exists: false,
          status: 404,
          namespace: 'nonexistent',
          data: null,
        });
      });

      it('should handle API error for list action', async () => {
        // Test: Error handling for list namespaces
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: false,
          status: 401,
          statusText: 'Unauthorized',
        } as any);

        const tool = coreToolRegistry.get('browse_namespaces');
        await expect(tool!.handler({ action: 'list' })).rejects.toThrow(
          'GitLab API error: 401 Unauthorized',
        );
      });

      it('should handle API error for get action', async () => {
        // Test: Error handling for get specific namespace
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: false,
          status: 403,
          statusText: 'Forbidden',
        } as any);

        const tool = coreToolRegistry.get('browse_namespaces');
        await expect(tool!.handler({ action: 'get', namespace_id: 'secret' })).rejects.toThrow(
          'GitLab API error: 403 Forbidden',
        );
      });
    });

    describe('browse_commits Handler', () => {
      it('should list commits with action: list (basic)', async () => {
        // Test: List commits for a project with no filters
        // Why this matters: Basic commit history browsing
        const mockApiResponse = [
          { id: 'abc123', short_id: 'abc', title: 'Initial commit', author_name: 'Test User' },
          { id: 'def456', short_id: 'def', title: 'Add feature', author_name: 'Test User' },
        ];

        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: jest.fn().mockResolvedValue(mockApiResponse),
        } as any);

        const tool = coreToolRegistry.get('browse_commits');
        const result = await tool!.handler({ action: 'list', project_id: '123' });

        const calledUrl = mockEnhancedFetch.mock.calls[0][0];
        expect(calledUrl).toContain('/api/v4/projects/123/repository/commits?');
        expect(result).toEqual(mockApiResponse);
      });

      it('should list commits with all filter parameters', async () => {
        // Test: List commits with all optional filters
        // Why this matters: Advanced filtering for commit history analysis
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: jest.fn().mockResolvedValue([]),
        } as any);

        const tool = coreToolRegistry.get('browse_commits');
        await tool!.handler({
          action: 'list',
          project_id: 'test/project',
          ref_name: 'main',
          since: '2024-01-01T00:00:00Z',
          until: '2024-12-31T23:59:59Z',
          path: 'src/index.ts',
          author: 'developer@example.com',
          all: true,
          with_stats: true,
          first_parent: true,
          order: 'topo',
          trailers: true,
          per_page: 100,
          page: 1,
        });

        const calledUrl = mockEnhancedFetch.mock.calls[0][0];
        expect(calledUrl).toContain('ref_name=main');
        expect(calledUrl).toContain('since=2024-01-01T00%3A00%3A00Z');
        expect(calledUrl).toContain('until=2024-12-31T23%3A59%3A59Z');
        expect(calledUrl).toContain('path=src%2Findex.ts');
        expect(calledUrl).toContain('author=developer%40example.com');
        expect(calledUrl).toContain('all=true');
        expect(calledUrl).toContain('with_stats=true');
        expect(calledUrl).toContain('first_parent=true');
        expect(calledUrl).toContain('order=topo');
        expect(calledUrl).toContain('trailers=true');
        expect(calledUrl).toContain('per_page=100');
        expect(calledUrl).toContain('page=1');
      });

      it('should get specific commit with action: get', async () => {
        // Test: Get single commit details by SHA
        // Why this matters: Retrieve commit metadata and stats
        const mockApiResponse = {
          id: 'abc123def456',
          short_id: 'abc123d',
          title: 'Add feature X',
          message: 'Add feature X\n\nDetailed description here.',
          author_name: 'Test User',
          author_email: 'test@example.com',
          authored_date: '2024-06-15T10:30:00Z',
        };

        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: jest.fn().mockResolvedValue(mockApiResponse),
        } as any);

        const tool = coreToolRegistry.get('browse_commits');
        const result = await tool!.handler({
          action: 'get',
          project_id: '123',
          sha: 'abc123def456',
        });

        const calledUrl = mockEnhancedFetch.mock.calls[0][0];
        expect(calledUrl).toContain('/api/v4/projects/123/repository/commits/abc123def456?');
        expect(result).toEqual(mockApiResponse);
      });

      it('should get commit with stats option', async () => {
        // Test: Get commit with file change statistics
        // Why this matters: Adds additions/deletions counts per file
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: jest
            .fn()
            .mockResolvedValue({ id: 'abc123', stats: { additions: 10, deletions: 5 } }),
        } as any);

        const tool = coreToolRegistry.get('browse_commits');
        await tool!.handler({
          action: 'get',
          project_id: '123',
          sha: 'abc123',
          stats: true,
        });

        const calledUrl = mockEnhancedFetch.mock.calls[0][0];
        expect(calledUrl).toContain('stats=true');
      });

      it('should get commit diff with action: diff', async () => {
        // Test: Get actual code changes from a commit
        // Why this matters: Review what code was changed in a commit
        const mockApiResponse = [
          {
            old_path: 'src/index.ts',
            new_path: 'src/index.ts',
            diff: "@@ -1,3 +1,5 @@\n+import { feature } from './feature';\n+\n export default function main() {",
          },
        ];

        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: jest.fn().mockResolvedValue(mockApiResponse),
        } as any);

        const tool = coreToolRegistry.get('browse_commits');
        const result = await tool!.handler({
          action: 'diff',
          project_id: '123',
          sha: 'abc123',
        });

        const calledUrl = mockEnhancedFetch.mock.calls[0][0];
        expect(calledUrl).toContain('/api/v4/projects/123/repository/commits/abc123/diff?');
        expect(result).toEqual(mockApiResponse);
      });

      it('should get commit diff with unidiff option', async () => {
        // Test: Get commit diff in unified format
        // Why this matters: Useful for patch generation
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: jest.fn().mockResolvedValue([]),
        } as any);

        const tool = coreToolRegistry.get('browse_commits');
        await tool!.handler({
          action: 'diff',
          project_id: '123',
          sha: 'abc123',
          unidiff: true,
        });

        const calledUrl = mockEnhancedFetch.mock.calls[0][0];
        expect(calledUrl).toContain('unidiff=true');
      });

      it('adds unified-diff headers itself before GitLab 16.5', async () => {
        // Older instances ignore `unidiff`; the tool reproduces GitLab's headers
        // (Gitlab::Git::Diff#unidiff) instead of returning bare hunks.
        const spy = jest
          .spyOn(ConnectionManager.getInstance(), 'getInstanceInfo')
          .mockReturnValue({ version: '16.4.0', tier: 'free' } as GitLabInstanceInfo);
        try {
          mockEnhancedFetch.mockResolvedValueOnce(
            okJson([
              {
                diff: '@@ -1 +1 @@\n-a\n+b\n',
                old_path: 'x',
                new_path: 'x',
                new_file: false,
                deleted_file: false,
              },
              {
                diff: '@@ -0,0 +1 @@\n+n\n',
                old_path: 'n',
                new_path: 'n',
                new_file: true,
                deleted_file: false,
              },
              {
                diff: '@@ -1 +0,0 @@\n-d\n',
                old_path: 'd',
                new_path: 'd',
                new_file: false,
                deleted_file: true,
              },
              {
                diff: 'Binary files differ\n',
                old_path: 'b',
                new_path: 'b',
                new_file: false,
                deleted_file: false,
              },
            ]),
          );

          const result = (await coreToolRegistry.get('browse_commits')!.handler({
            action: 'diff',
            project_id: '123',
            sha: 'abc123',
            unidiff: true,
          })) as Array<{ diff: string }>;

          expect(mockEnhancedFetch.mock.calls[0][0]).not.toContain('unidiff');
          expect(result.map((d) => d.diff)).toEqual([
            '--- a/x\n+++ b/x\n@@ -1 +1 @@\n-a\n+b\n',
            '--- /dev/null\n+++ b/n\n@@ -0,0 +1 @@\n+n\n',
            '--- a/d\n+++ /dev/null\n@@ -1 +0,0 @@\n-d\n',
            'Binary files differ\n',
          ]);
        } finally {
          spy.mockRestore();
        }
      });

      it('rejects a malformed diff list when emulating unidiff', async () => {
        // The headers are built from old_path/new_path/new_file/deleted_file; a
        // body lacking them must fail loudly, not produce "a/undefined" headers.
        const spy = jest
          .spyOn(ConnectionManager.getInstance(), 'getInstanceInfo')
          .mockReturnValue({ version: '16.4.0', tier: 'free' } as GitLabInstanceInfo);
        try {
          mockEnhancedFetch.mockResolvedValueOnce(okJson([{ diff: '@@ -1 +1 @@\n-a\n+b\n' }]));
          const tool = coreToolRegistry.get('browse_commits');
          await expect(
            tool!.handler({ action: 'diff', project_id: '123', sha: 'abc123', unidiff: true }),
          ).rejects.toThrow('GitLab API error: unexpected commit diff response');
        } finally {
          spy.mockRestore();
        }
      });

      describe('diff with line_patterns', () => {
        const FULL_SHA = 'a'.repeat(40);
        const page = (files: unknown, next: string) =>
          ({
            ok: true,
            status: 200,
            headers: new Headers({ 'x-next-page': next }),
            json: jest.fn().mockResolvedValue(files),
          }) as unknown as Response;
        const change = (path: string, line: string) => ({
          old_path: path,
          new_path: path,
          new_file: false,
          renamed_file: false,
          deleted_file: false,
          diff: `@@ -0,0 +1,1 @@\n+${line}\n`,
        });

        // The endpoint pages files; without a page every page is searched, so a match on a
        // later page is found and an empty result covers the whole commit.
        it('searches every page when no page is asked for', async () => {
          mockEnhancedFetch
            .mockResolvedValueOnce(page([change('a.ts', 'ok')], '2'))
            .mockResolvedValueOnce(page([change('b.ts', 'TODO later')], ''));

          const result = await coreToolRegistry.get('browse_commits')!.handler({
            action: 'diff',
            project_id: '123',
            sha: FULL_SHA,
            unidiff: true,
            line_patterns: ['TODO'],
          });

          const urls = mockEnhancedFetch.mock.calls.map((call) => String(call[0]));
          expect(urls).toHaveLength(2);
          expect(urls[0]).toContain('per_page=100');
          expect(urls[0]).toContain('page=1');
          expect(urls[1]).toContain('page=2');
          // The search returns no diff text, so unified headers are never requested.
          expect(urls[0]).not.toContain('unidiff');
          expect(result).toEqual({
            diffs: [
              expect.objectContaining({
                new_path: 'b.ts',
                matches: [expect.objectContaining({ new_line: 1, text: 'TODO later' })],
              }),
            ],
            not_scanned: [],
            _filtered: expect.objectContaining({ files_scanned: 2, match_count: 1 }),
          });
        });

        // One page reads one commit, so a short reference is used as given.
        it('searches only the page asked for', async () => {
          mockEnhancedFetch.mockResolvedValueOnce(page([change('b.ts', 'TODO')], '4'));

          await coreToolRegistry.get('browse_commits')!.handler({
            action: 'diff',
            project_id: '123',
            sha: 'abc123',
            page: 3,
            per_page: 10,
            line_patterns: ['TODO'],
          });

          expect(mockEnhancedFetch).toHaveBeenCalledTimes(1);
          expect(String(mockEnhancedFetch.mock.calls[0][0])).toContain('page=3');
        });

        // A continuation that is not a later page would leave pages unread: the call fails
        // rather than report a partial search as complete, and does not loop on it.
        it.each(['1', 'next'])('refuses a next page header of %j', async (next) => {
          mockEnhancedFetch.mockResolvedValueOnce(page([change('a.ts', 'TODO')], next));

          await expect(
            coreToolRegistry.get('browse_commits')!.handler({
              action: 'diff',
              project_id: '123',
              sha: FULL_SHA,
              line_patterns: ['TODO'],
            }),
          ).rejects.toThrow(`unexpected next page "${next}" after page 1`);
          expect(mockEnhancedFetch).toHaveBeenCalledTimes(1);
        });

        // A branch moves; every page must read the same commit, so the name is resolved once.
        it('pins a branch to its commit before reading pages', async () => {
          mockEnhancedFetch
            .mockResolvedValueOnce(okJson({ id: FULL_SHA }))
            .mockResolvedValueOnce(page([change('a.ts', 'ok')], '2'))
            .mockResolvedValueOnce(page([change('b.ts', 'TODO')], ''));

          await coreToolRegistry.get('browse_commits')!.handler({
            action: 'diff',
            project_id: '123',
            sha: 'main',
            line_patterns: ['TODO'],
          });

          const urls = mockEnhancedFetch.mock.calls.map((call) => String(call[0]));
          expect(urls[0]).toContain('/repository/commits/main?');
          expect(urls[1]).toContain(`/repository/commits/${FULL_SHA}/diff?`);
          expect(urls[2]).toContain(`/repository/commits/${FULL_SHA}/diff?`);
        });

        // A malformed entry fails as a GitLab response error, not a TypeError in the search.
        it('refuses a malformed diff entry', async () => {
          mockEnhancedFetch.mockResolvedValueOnce(page([null], ''));

          await expect(
            coreToolRegistry.get('browse_commits')!.handler({
              action: 'diff',
              project_id: '123',
              sha: FULL_SHA,
              line_patterns: ['TODO'],
            }),
          ).rejects.toThrow('GitLab API error: unexpected diff response');
        });

        it('rejects a body that is not a file list', async () => {
          mockEnhancedFetch.mockResolvedValueOnce(page({ message: 'odd' }, ''));

          await expect(
            coreToolRegistry.get('browse_commits')!.handler({
              action: 'diff',
              project_id: '123',
              sha: FULL_SHA,
              line_patterns: ['TODO'],
            }),
          ).rejects.toThrow('GitLab API error: unexpected diff response (body:');
        });
      });

      it('should handle API error for list action', async () => {
        // Test: Error handling for commit list
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: false,
          status: 404,
          statusText: 'Not Found',
        } as any);

        const tool = coreToolRegistry.get('browse_commits');
        await expect(tool!.handler({ action: 'list', project_id: 'nonexistent' })).rejects.toThrow(
          'GitLab API error: 404 Not Found',
        );
      });

      it('should handle API error for get action', async () => {
        // Test: Error handling for getting specific commit
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: false,
          status: 404,
          statusText: 'Not Found',
        } as any);

        const tool = coreToolRegistry.get('browse_commits');
        await expect(
          tool!.handler({ action: 'get', project_id: '123', sha: 'invalid' }),
        ).rejects.toThrow('GitLab API error: 404 Not Found');
      });

      it('should handle API error for diff action', async () => {
        // Test: Error handling for commit diff
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: false,
          status: 500,
          statusText: 'Internal Server Error',
        } as any);

        const tool = coreToolRegistry.get('browse_commits');
        await expect(
          tool!.handler({ action: 'diff', project_id: '123', sha: 'abc123' }),
        ).rejects.toThrow('GitLab API error: 500 Internal Server Error');
      });

      describe('comments', () => {
        /** Queue an error response whose body carries GitLab's reason. */
        const errorWithReason = (status: number, statusText: string, message: string) =>
          ({
            ok: false,
            status,
            statusText,
            json: jest.fn().mockResolvedValue({ message }),
          }) as unknown as Response;

        it('lists the comments of a commit named by a ref, forwarding pagination', async () => {
          // A ref name with a slash must stay one path segment.
          const comments = [
            {
              note: 'Looks good',
              path: null,
              line: null,
              line_type: null,
              author: { id: 1 },
              created_at: '2024-06-15T10:00:00Z',
            },
            {
              note: 'Typo here',
              path: 'README.md',
              line: 3,
              line_type: 'new',
              author: { id: 2 },
              created_at: '2024-06-15T11:00:00Z',
            },
          ];
          mockEnhancedFetch.mockResolvedValueOnce(okJson(comments));

          const tool = coreToolRegistry.get('browse_commits');
          const result = await tool!.handler({
            action: 'comments',
            project_id: 'group/project',
            sha: 'release/1.0',
            per_page: 50,
            page: 2,
          });

          expect(mockEnhancedFetch).toHaveBeenCalledTimes(1);
          expect(mockEnhancedFetch.mock.calls[0][0]).toBe(
            'https://gitlab.example.com/api/v4/projects/group%2Fproject/repository/commits/release%2F1.0/comments?per_page=50&page=2',
          );
          expect(result).toEqual(comments);
        });

        it('refuses an answer that is not a list of comments', async () => {
          mockEnhancedFetch.mockResolvedValueOnce(okJson({ message: 'unexpected' }));
          const tool = coreToolRegistry.get('browse_commits');
          await expect(
            tool!.handler({ action: 'comments', project_id: '123', sha: 'abc123' }),
          ).rejects.toThrow('GitLab API error: unexpected commit comments response');
        });

        it('returns an empty list for a readable commit without comments', async () => {
          mockEnhancedFetch.mockResolvedValueOnce(okJson([]));
          const tool = coreToolRegistry.get('browse_commits');
          await expect(
            tool!.handler({ action: 'comments', project_id: '123', sha: 'abc123' }),
          ).resolves.toEqual([]);
        });

        it('tells an unknown commit apart from a project the caller cannot see', async () => {
          const tool = coreToolRegistry.get('browse_commits');
          mockEnhancedFetch.mockResolvedValueOnce(
            errorWithReason(404, 'Not Found', '404 Commit Not Found'),
          );
          await expect(
            tool!.handler({ action: 'comments', project_id: '123', sha: 'deadbeef' }),
          ).rejects.toThrow('GitLab API error: 404 Not Found - 404 Commit Not Found');

          mockEnhancedFetch.mockResolvedValueOnce(
            errorWithReason(404, 'Not Found', '404 Project Not Found'),
          );
          await expect(
            tool!.handler({ action: 'comments', project_id: 'hidden/project', sha: 'abc123' }),
          ).rejects.toThrow('GitLab API error: 404 Not Found - 404 Project Not Found');
        });

        it('reports a refusal whose JSON body has no message by its status alone', async () => {
          mockEnhancedFetch.mockResolvedValueOnce({
            ok: false,
            status: 422,
            statusText: 'Unprocessable Entity',
            json: jest.fn().mockResolvedValue({ error: 'invalid' }),
          } as unknown as Response);
          const tool = coreToolRegistry.get('browse_commits');
          await expect(
            tool!.handler({ action: 'comments', project_id: '123', sha: 'abc123' }),
          ).rejects.toThrow(/^GitLab API error: 422 Unprocessable Entity$/);
        });

        it('reports a refusal without a JSON body by its status alone', async () => {
          mockEnhancedFetch.mockResolvedValueOnce({
            ok: false,
            status: 403,
            statusText: 'Forbidden',
            json: jest.fn().mockRejectedValue(new SyntaxError('Unexpected token')),
          } as unknown as Response);
          const tool = coreToolRegistry.get('browse_commits');
          await expect(
            tool!.handler({ action: 'comments', project_id: '123', sha: 'abc123' }),
          ).rejects.toThrow(/^GitLab API error: 403 Forbidden$/);
        });

        it('leaves the other commit actions without a comments request', async () => {
          // list, get and diff results stay as they were.
          mockEnhancedFetch.mockResolvedValueOnce(okJson({ id: 'abc123' }));
          const tool = coreToolRegistry.get('browse_commits');
          await tool!.handler({ action: 'get', project_id: '123', sha: 'abc123' });
          expect(mockEnhancedFetch.mock.calls[0][0]).not.toContain('/comments');
        });
      });
    });

    describe('browse_events Handler', () => {
      it('should list user events with action: user (basic)', async () => {
        // Test: List current user's activity feed
        // Why this matters: Track user's own activity across all projects
        const mockApiResponse = [
          {
            id: 1,
            action_name: 'pushed',
            target_type: 'Project',
            created_at: '2024-06-15T10:00:00Z',
          },
          {
            id: 2,
            action_name: 'commented',
            target_type: 'Issue',
            created_at: '2024-06-15T09:00:00Z',
          },
        ];

        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: jest.fn().mockResolvedValue(mockApiResponse),
        } as any);

        const tool = coreToolRegistry.get('browse_events');
        const result = await tool!.handler({ action: 'user' });

        const calledUrl = mockEnhancedFetch.mock.calls[0][0];
        expect(calledUrl).toContain('/api/v4/events?');
        expect(result).toEqual(mockApiResponse);
      });

      it('should list user events with all filter parameters', async () => {
        // Test: List user events with all optional filters
        // Why this matters: Filter activity by type, action, date range
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: jest.fn().mockResolvedValue([]),
        } as any);

        const tool = coreToolRegistry.get('browse_events');
        await tool!.handler({
          action: 'user',
          target_type: 'merge_request',
          event_action: 'merged',
          before: '2024-12-31',
          after: '2024-01-01',
          sort: 'desc',
          per_page: 50,
          page: 2,
        });

        const calledUrl = mockEnhancedFetch.mock.calls[0][0];
        expect(calledUrl).toContain('target_type=merge_request');
        expect(calledUrl).toContain('action=merged');
        expect(calledUrl).toContain('before=2024-12-31');
        expect(calledUrl).toContain('after=2024-01-01');
        expect(calledUrl).toContain('sort=desc');
        expect(calledUrl).toContain('per_page=50');
        expect(calledUrl).toContain('page=2');
      });

      it('should list project events with action: project (basic)', async () => {
        // Test: List activity feed for a specific project
        // Why this matters: Monitor project-specific activity
        const mockApiResponse = [
          { id: 1, action_name: 'pushed', project_id: 123, created_at: '2024-06-15T10:00:00Z' },
        ];

        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: jest.fn().mockResolvedValue(mockApiResponse),
        } as any);

        const tool = coreToolRegistry.get('browse_events');
        const result = await tool!.handler({ action: 'project', project_id: '123' });

        const calledUrl = mockEnhancedFetch.mock.calls[0][0];
        expect(calledUrl).toContain('/api/v4/projects/123/events?');
        expect(result).toEqual(mockApiResponse);
      });

      it('should list project events with all filter parameters', async () => {
        // Test: List project events with all optional filters
        // Why this matters: Filter project activity by type, action, date range
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: jest.fn().mockResolvedValue([]),
        } as any);

        const tool = coreToolRegistry.get('browse_events');
        await tool!.handler({
          action: 'project',
          project_id: 'test/project',
          target_type: 'issue',
          event_action: 'created',
          before: '2024-06-30',
          after: '2024-06-01',
          sort: 'asc',
          per_page: 25,
          page: 1,
        });

        const calledUrl = mockEnhancedFetch.mock.calls[0][0];
        expect(calledUrl).toContain('/api/v4/projects/test%2Fproject/events?');
        expect(calledUrl).toContain('target_type=issue');
        expect(calledUrl).toContain('action=created');
        expect(calledUrl).toContain('before=2024-06-30');
        expect(calledUrl).toContain('after=2024-06-01');
        expect(calledUrl).toContain('sort=asc');
        expect(calledUrl).toContain('per_page=25');
        expect(calledUrl).toContain('page=1');
      });

      it('should handle API error for user events', async () => {
        // Test: Error handling for user events
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: false,
          status: 401,
          statusText: 'Unauthorized',
        } as any);

        const tool = coreToolRegistry.get('browse_events');
        await expect(tool!.handler({ action: 'user' })).rejects.toThrow(
          'GitLab API error: 401 Unauthorized',
        );
      });

      it('should handle API error for project events', async () => {
        // Test: Error handling for project events
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: false,
          status: 404,
          statusText: 'Not Found',
        } as any);

        const tool = coreToolRegistry.get('browse_events');
        await expect(
          tool!.handler({ action: 'project', project_id: 'nonexistent' }),
        ).rejects.toThrow('GitLab API error: 404 Not Found');
      });

      describe('user with user_id', () => {
        it('reads the contribution events of a named user with every filter', async () => {
          const events = [{ id: 7, action_name: 'pushed to', author_username: 'alice' }];
          mockEnhancedFetch.mockResolvedValueOnce(okJson(events));

          const tool = coreToolRegistry.get('browse_events');
          const result = await tool!.handler({
            action: 'user',
            user_id: 'alice',
            target_type: 'issue',
            event_action: 'created',
            before: '2024-12-31',
            after: '2024-01-01',
            sort: 'asc',
            per_page: 20,
            page: 3,
          });

          expect(mockEnhancedFetch).toHaveBeenCalledTimes(1);
          expect(mockEnhancedFetch.mock.calls[0][0]).toBe(
            'https://gitlab.example.com/api/v4/users/alice/events?target_type=issue&action=created&before=2024-12-31&after=2024-01-01&sort=asc&per_page=20&page=3',
          );
          expect(result).toEqual(events);
        });

        it('takes a numeric user ID as it is', async () => {
          mockEnhancedFetch.mockResolvedValueOnce(okJson([]));
          const tool = coreToolRegistry.get('browse_events');
          await tool!.handler({ action: 'user', user_id: 42 });
          expect(mockEnhancedFetch.mock.calls[0][0]).toBe(
            'https://gitlab.example.com/api/v4/users/42/events?per_page=20',
          );
        });

        it('resolves a username with a dot to its ID, which the events route cannot take', async () => {
          mockEnhancedFetch
            .mockResolvedValueOnce(okJson([{ id: 15, username: 'john.doe' }]))
            .mockResolvedValueOnce(okJson([]));

          const tool = coreToolRegistry.get('browse_events');
          await tool!.handler({ action: 'user', user_id: 'john.doe', per_page: 5 });

          expect(mockEnhancedFetch.mock.calls[0][0]).toBe(
            'https://gitlab.example.com/api/v4/users?username=john.doe',
          );
          expect(mockEnhancedFetch.mock.calls[1][0]).toBe(
            'https://gitlab.example.com/api/v4/users/15/events?per_page=5',
          );
        });

        it('reports an unknown dotted username without reading events', async () => {
          mockEnhancedFetch.mockResolvedValueOnce(okJson([]));
          const tool = coreToolRegistry.get('browse_events');
          await expect(tool!.handler({ action: 'user', user_id: 'no.one' })).rejects.toThrow(
            'GitLab API error: 404 Not Found - 404 User Not Found',
          );
          expect(mockEnhancedFetch).toHaveBeenCalledTimes(1);
        });

        it('refuses an unexpected user lookup answer', async () => {
          mockEnhancedFetch.mockResolvedValueOnce(okJson({ id: 'x' }));
          const tool = coreToolRegistry.get('browse_events');
          await expect(tool!.handler({ action: 'user', user_id: 'john.doe' })).rejects.toThrow(
            'GitLab API error: unexpected users response',
          );
        });

        it('passes a failed user lookup through', async () => {
          mockEnhancedFetch.mockResolvedValueOnce({
            ok: false,
            status: 401,
            statusText: 'Unauthorized',
            json: jest.fn().mockResolvedValue({ message: '401 Unauthorized' }),
          } as unknown as Response);
          const tool = coreToolRegistry.get('browse_events');
          await expect(tool!.handler({ action: 'user', user_id: 'john.doe' })).rejects.toThrow(
            'GitLab API error: 401 Unauthorized - 401 Unauthorized',
          );
        });

        it("reports GitLab's reason for an unknown user", async () => {
          mockEnhancedFetch.mockResolvedValueOnce({
            ok: false,
            status: 404,
            statusText: 'Not Found',
            json: jest.fn().mockResolvedValue({ message: '404 User Not Found' }),
          } as unknown as Response);
          const tool = coreToolRegistry.get('browse_events');
          await expect(tool!.handler({ action: 'user', user_id: 'ghost' })).rejects.toThrow(
            'GitLab API error: 404 Not Found - 404 User Not Found',
          );
        });

        it('refuses an empty user_id rather than reading your own events', async () => {
          const tool = coreToolRegistry.get('browse_events');
          await expect(tool!.handler({ action: 'user', user_id: '' })).rejects.toThrow();
          expect(mockEnhancedFetch).not.toHaveBeenCalled();
        });
      });
    });

    describe('manage_todos Handler', () => {
      it('should mark single todo as done with action: mark_done', async () => {
        // Test: mark_done action with specific todo ID
        // Why this matters: Users need to complete individual todos
        // Edge case: Verifies POST to /todos/{id}/mark_as_done endpoint
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: jest.fn().mockResolvedValue({ id: 1, state: 'done' }),
        } as any);

        const tool = coreToolRegistry.get('manage_todos');
        const result = await tool!.handler({ action: 'mark_done', id: 1 });

        expect(mockEnhancedFetch).toHaveBeenCalledWith(
          'https://gitlab.example.com/api/v4/todos/1/mark_as_done',
          { method: 'POST' },
        );

        expect(result).toMatchObject({ id: 1, state: 'done' });
      });

      it('should mark ALL todos as done with action: mark_all_done', async () => {
        // Test: Bulk operation to complete all pending todos at once
        // Why this matters: Users often need to clear their entire todo queue
        // Edge case: This endpoint returns 204 No Content, not a JSON body
        // Handler returns a success object since there's no todo to return
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          status: 204,
        } as any);

        const tool = coreToolRegistry.get('manage_todos');
        const result = await tool!.handler({ action: 'mark_all_done' });

        expect(mockEnhancedFetch).toHaveBeenCalledWith(
          'https://gitlab.example.com/api/v4/todos/mark_all_as_done',
          { method: 'POST' },
        );

        expect(result).toMatchObject({ success: true, message: 'All todos marked as done' });
      });

      it('should restore completed todo back to pending with action: restore', async () => {
        // Test: Undo a completed todo, returning it to pending state
        // Why this matters: Users may accidentally mark todos done
        // Edge case: Uses /mark_as_pending endpoint (not /restore)
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: jest.fn().mockResolvedValue({ id: 1, state: 'pending' }),
        } as any);

        const tool = coreToolRegistry.get('manage_todos');
        const result = await tool!.handler({ action: 'restore', id: 1 });

        expect(mockEnhancedFetch).toHaveBeenCalledWith(
          'https://gitlab.example.com/api/v4/todos/1/mark_as_pending',
          { method: 'POST' },
        );

        expect(result).toMatchObject({ id: 1, state: 'pending' });
      });

      it('should require id for mark_done action', async () => {
        // Test: Validation that id is required for single-todo operations
        // Why this matters: Prevents calling mark_done without specifying which todo
        // Edge case: Should throw at schema validation (Zod discriminated union enforces id)
        const tool = coreToolRegistry.get('manage_todos');

        // Discriminated union schema now enforces id at parse time
        await expect(tool!.handler({ action: 'mark_done' })).rejects.toThrow();

        // Verify no API call was made
        expect(mockEnhancedFetch).not.toHaveBeenCalled();
      });

      it('should require id for restore action', async () => {
        // Test: Validation that id is required for restore operation
        // Why this matters: Can't restore without knowing which todo to restore
        // Edge case: Same validation as mark_done - Zod enforces id at parse time
        const tool = coreToolRegistry.get('manage_todos');

        // Discriminated union schema now enforces id at parse time
        await expect(tool!.handler({ action: 'restore' })).rejects.toThrow();

        // Verify no API call was made
        expect(mockEnhancedFetch).not.toHaveBeenCalled();
      });

      it('should NOT require id for mark_all_done action', async () => {
        // Test: mark_all_done is a bulk operation that doesn't need specific ID
        // Why this matters: Verifies the id validation logic is correct
        // Edge case: id parameter should be ignored for mark_all_done
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          status: 204,
        } as any);

        const tool = coreToolRegistry.get('manage_todos');
        // Should not throw even without id
        const result = await tool!.handler({ action: 'mark_all_done' });

        expect(result).toMatchObject({ success: true });
      });

      it('should throw error on API failure', async () => {
        // Test: Proper error handling when GitLab API returns error
        // Why this matters: Users need clear error messages on failures
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: false,
          status: 404,
          statusText: 'Not Found',
        } as any);

        const tool = coreToolRegistry.get('manage_todos');

        await expect(tool!.handler({ action: 'mark_done', id: 999999 })).rejects.toThrow(
          'GitLab API error: 404 Not Found',
        );
      });

      it('should throw error for mark_all_done API failure', async () => {
        // Test: Error handling for mark_all_done operation
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: false,
          status: 500,
          statusText: 'Internal Server Error',
        } as any);

        const tool = coreToolRegistry.get('manage_todos');
        await expect(tool!.handler({ action: 'mark_all_done' })).rejects.toThrow(
          'GitLab API error: 500 Internal Server Error',
        );
      });

      it('should throw error for restore API failure', async () => {
        // Test: Error handling for restore operation
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: false,
          status: 404,
          statusText: 'Not Found',
        } as any);

        const tool = coreToolRegistry.get('manage_todos');
        await expect(tool!.handler({ action: 'restore', id: 123 })).rejects.toThrow(
          'GitLab API error: 404 Not Found',
        );
      });

      it('should throw when manage_todos action is denied', async () => {
        mockIsActionDenied.mockReturnValueOnce(true);

        const tool = coreToolRegistry.get('manage_todos');
        await expect(tool!.handler({ action: 'mark_done', id: 1 })).rejects.toThrow(
          "Action 'mark_done' is not allowed for manage_todos tool",
        );
      });
    });

    describe('browse_users Handler', () => {
      it('should search users with basic parameters (non-smart search)', async () => {
        // Test: Search users without smart search (direct API call)
        // Why this matters: Basic user listing functionality
        const mockApiResponse = [
          { id: 1, username: 'user1', name: 'User One' },
          { id: 2, username: 'user2', name: 'User Two' },
        ];

        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: jest.fn().mockResolvedValue(mockApiResponse),
        } as any);

        const tool = coreToolRegistry.get('browse_users');
        const result = await tool!.handler({ action: 'search', smart_search: false });

        const calledUrl = mockEnhancedFetch.mock.calls[0][0];
        expect(calledUrl).toContain('/api/v4/users?');
        expect(result).toEqual(mockApiResponse);
      });

      it('should search users with filter parameters', async () => {
        // Test: Search users with various filters
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: jest.fn().mockResolvedValue([]),
        } as any);

        const tool = coreToolRegistry.get('browse_users');
        await tool!.handler({
          action: 'search',
          smart_search: false,
          active: true,
          blocked: false,
          per_page: 50,
        });

        const calledUrl = mockEnhancedFetch.mock.calls[0][0];
        expect(calledUrl).toContain('active=true');
        expect(calledUrl).toContain('blocked=false');
        expect(calledUrl).toContain('per_page=50');
      });

      it('reports a humans filter it could only partly apply on older GitLab', async () => {
        // Before 17.3 non-admin tokens do not see the bot flag, so the list may
        // still hold bots other than project bots; the result must say so.
        const spy = jest
          .spyOn(ConnectionManager.getInstance(), 'getInstanceInfo')
          .mockReturnValue({ version: '17.2.0', tier: 'free' } as GitLabInstanceInfo);
        try {
          mockEnhancedFetch.mockResolvedValueOnce({
            ok: true,
            status: 200,
            json: jest.fn().mockResolvedValue([{ id: 1, username: 'alice', state: 'active' }]),
          } as any);

          const tool = coreToolRegistry.get('browse_users');
          const result = (await tool!.handler({
            action: 'search',
            smart_search: false,
            humans: true,
          })) as { users: Array<{ id: number }>; _warning: string };

          expect(result.users.map((u) => u.id)).toEqual([1]);
          expect(result._warning).toContain('bot accounts other than project bots may be included');
        } finally {
          spy.mockRestore();
        }
      });

      it('should handle API error for browse_users', async () => {
        // Test: Error handling for user listing
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: false,
          status: 401,
          statusText: 'Unauthorized',
        } as any);

        const tool = coreToolRegistry.get('browse_users');
        await expect(tool!.handler({ action: 'search', smart_search: false })).rejects.toThrow(
          'GitLab API error: 401 Unauthorized',
        );
      });

      it('should use smart search when search query provided without explicit smart_search flag', async () => {
        const mockResult = {
          users: [{ id: 1, username: 'john' }],
          searchMetadata: {
            query: 'john',
            pattern: { type: 'name' as const, hasTransliteration: false, originalQuery: 'john' },
            searchPhases: [{ phase: 'exact', params: {}, resultCount: 1 }],
            totalApiCalls: 1,
          },
        };
        mockSmartUserSearch.mockResolvedValueOnce(mockResult);

        const tool = coreToolRegistry.get('browse_users');
        const result = await tool!.handler({
          action: 'search',
          search: 'john',
        });

        expect(mockSmartUserSearch).toHaveBeenCalledWith(
          'john',
          expect.objectContaining({ per_page: 20 }),
        );
        expect(result).toEqual(mockResult);
      });

      it('should use smart search with username parameter', async () => {
        const mockResult = {
          users: [{ id: 2, username: 'jane' }],
          searchMetadata: {
            query: 'jane',
            pattern: {
              type: 'username' as const,
              hasTransliteration: false,
              originalQuery: 'jane',
            },
            searchPhases: [{ phase: 'exact', params: {}, resultCount: 1 }],
            totalApiCalls: 1,
          },
        };
        mockSmartUserSearch.mockResolvedValueOnce(mockResult);

        const tool = coreToolRegistry.get('browse_users');
        const result = await tool!.handler({
          action: 'search',
          smart_search: true,
          username: 'jane',
        });

        expect(mockSmartUserSearch).toHaveBeenCalledWith(
          'jane',
          expect.objectContaining({ per_page: 20 }),
        );
        expect(result).toEqual(mockResult);
      });

      it('should get user by ID', async () => {
        const mockUser = { id: 42, username: 'admin', name: 'Admin User' };
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          json: jest.fn().mockResolvedValue(mockUser),
        } as any);

        const tool = coreToolRegistry.get('browse_users');
        const result = await tool!.handler({
          action: 'get',
          user_id: '42',
        });

        expect(mockEnhancedFetch).toHaveBeenCalledWith(
          'https://gitlab.example.com/api/v4/users/42',
        );
        expect(result).toEqual(mockUser);
      });

      it('should handle get user API error', async () => {
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: false,
          status: 404,
          statusText: 'Not Found',
        } as any);

        const tool = coreToolRegistry.get('browse_users');
        await expect(tool!.handler({ action: 'get', user_id: '999' })).rejects.toThrow(
          'GitLab API error: 404 Not Found',
        );
      });

      it('should throw when browse_users action is denied', async () => {
        mockIsActionDenied.mockReturnValueOnce(true);

        const tool = coreToolRegistry.get('browse_users');
        await expect(tool!.handler({ action: 'search', smart_search: false })).rejects.toThrow(
          "Action 'search' is not allowed for browse_users tool",
        );
      });
    });

    describe('manage_namespace Handler', () => {
      it('should create group with basic parameters', async () => {
        // Test: Create a new GitLab group
        // Why this matters: Group creation for project organization
        const mockApiResponse = {
          id: 100,
          name: 'New Group',
          path: 'new-group',
          visibility: 'private',
        };

        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          status: 201,
          json: jest.fn().mockResolvedValue(mockApiResponse),
        } as any);

        const tool = coreToolRegistry.get('manage_namespace');
        const result = await tool!.handler({
          action: 'create',
          name: 'New Group',
          path: 'new-group',
        });

        expect(mockEnhancedFetch).toHaveBeenCalledWith(
          'https://gitlab.example.com/api/v4/groups',
          expect.objectContaining({
            method: 'POST',
          }),
        );
        expect(result).toEqual(mockApiResponse);
      });

      it('should create group with all optional parameters', async () => {
        // Test: Create group with description, visibility, parent_id, lfs, access, protection, avatar
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          status: 201,
          json: jest.fn().mockResolvedValue({ id: 200, name: 'Full Group' }),
        } as any);

        const tool = coreToolRegistry.get('manage_namespace');
        await tool!.handler({
          action: 'create',
          name: 'Full Group',
          path: 'full-group',
          description: 'A fully configured group',
          visibility: 'internal',
          parent_id: 42,
          lfs_enabled: true,
          request_access_enabled: false,
          default_branch_protection: 2,
          avatar: 'https://example.com/avatar.png',
        });

        const body = (mockEnhancedFetch.mock.calls[0][1] as { body: string }).body;
        expect(body).toContain('name=Full+Group');
        expect(body).toContain('path=full-group');
        expect(body).toContain('description=A+fully+configured+group');
        expect(body).toContain('visibility=internal');
        expect(body).toContain('parent_id=42');
        expect(body).toContain('lfs_enabled=true');
        expect(body).toContain('request_access_enabled=false');
        expect(body).toContain('default_branch_protection=2');
        expect(body).toContain('avatar=https%3A%2F%2Fexample.com%2Favatar.png');
      });

      it('should handle API error for manage_namespace create', async () => {
        // Test: Error handling for group creation
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: false,
          status: 409,
          statusText: 'Conflict',
        } as any);

        const tool = coreToolRegistry.get('manage_namespace');
        await expect(
          tool!.handler({ action: 'create', name: 'Existing', path: 'existing' }),
        ).rejects.toThrow('GitLab API error: 409 Conflict');
      });

      it('should throw when manage_namespace action is denied', async () => {
        mockIsActionDenied.mockReturnValueOnce(true);

        const tool = coreToolRegistry.get('manage_namespace');
        await expect(
          tool!.handler({ action: 'create', name: 'Test', path: 'test' }),
        ).rejects.toThrow("Action 'create' is not allowed for manage_namespace tool");
      });
    });

    describe('manage_project Handler (additional edge cases)', () => {
      it('should fork with all optional parameters', async () => {
        // Test: Fork with custom name, path, and namespace
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          status: 201,
          json: jest.fn().mockResolvedValue({
            id: 3000,
            name: 'my-custom-fork',
            path: 'custom-path',
          }),
        } as any);

        const tool = coreToolRegistry.get('manage_project');
        const result = await tool!.handler({
          action: 'fork',
          project_id: 'original/project',
          namespace: 'my-namespace',
          namespace_path: 'my-namespace-path',
          fork_name: 'my-custom-fork',
          fork_path: 'custom-path',
        });

        const calledUrl = mockEnhancedFetch.mock.calls[0][0];
        expect(calledUrl).toContain('/api/v4/projects/original%2Fproject/fork');

        const calledBody = (mockEnhancedFetch.mock.calls[0][1] as { body: string }).body;
        expect(calledBody).toContain('namespace=my-namespace');
        expect(calledBody).toContain('namespace_path=my-namespace-path');
        expect(calledBody).toContain('name=my-custom-fork');
        expect(calledBody).toContain('path=custom-path');

        expect(result).toMatchObject({
          id: 3000,
          name: 'my-custom-fork',
        });
      });

      it('should handle fork API error', async () => {
        // Test: Error handling for fork operation
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: false,
          status: 403,
          statusText: 'Forbidden',
        } as any);

        const tool = coreToolRegistry.get('manage_project');
        await expect(tool!.handler({ action: 'fork', project_id: 'private/repo' })).rejects.toThrow(
          'GitLab API error: 403 Forbidden',
        );
      });

      it('should handle create with namespace resolution failure', async () => {
        // Test: Error when namespace doesn't exist
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: false,
          status: 404,
          statusText: 'Not Found',
        } as any);

        const tool = coreToolRegistry.get('manage_project');
        await expect(
          tool!.handler({
            action: 'create',
            name: 'new-project',
            namespace: 'nonexistent-namespace',
          }),
        ).rejects.toThrow("Namespace 'nonexistent-namespace' not found or not accessible");
      });

      it('should handle create when project already exists', async () => {
        // Test: Error when trying to create a project that already exists
        // Mock namespace check (exists)
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: jest.fn().mockResolvedValue({ id: 10, full_path: 'my-group' }),
        } as any);

        // Mock project check (already exists)
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: jest.fn().mockResolvedValue({ id: 999 }),
        } as any);

        const tool = coreToolRegistry.get('manage_project');
        await expect(
          tool!.handler({
            action: 'create',
            name: 'existing-project',
            namespace: 'my-group',
          }),
        ).rejects.toThrow("Project 'my-group/existing-project' already exists (ID: 999).");
      });

      it('should create repository with all optional feature flags', async () => {
        // Test: Create with all feature flags enabled
        // The caller's own namespace, then the free project path
        mockEnhancedFetch.mockResolvedValueOnce(okJson({ username: 'alice' }));
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: false,
          status: 404,
        } as any);

        // Mock project creation success
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          status: 201,
          json: jest.fn().mockResolvedValue({ id: 4000, name: 'full-featured' }),
        } as any);

        const tool = coreToolRegistry.get('manage_project');
        await tool!.handler({
          action: 'create',
          name: 'full-featured',
          description: 'Full featured project',
          visibility: 'public',
          initialize_with_readme: true,
          issues_enabled: true,
          merge_requests_enabled: true,
          jobs_enabled: true,
          wiki_enabled: false,
          snippets_enabled: false,
          lfs_enabled: true,
          request_access_enabled: false,
          only_allow_merge_if_pipeline_succeeds: true,
          only_allow_merge_if_all_discussions_are_resolved: true,
        });

        // Third call is the project creation
        const calledBody = (mockEnhancedFetch.mock.calls[2][1] as { body: string }).body;
        expect(calledBody).toContain('issues_enabled=true');
        expect(calledBody).toContain('merge_requests_enabled=true');
        expect(calledBody).toContain('jobs_enabled=true');
        expect(calledBody).toContain('wiki_enabled=false');
        expect(calledBody).toContain('snippets_enabled=false');
        expect(calledBody).toContain('lfs_enabled=true');
        expect(calledBody).toContain('request_access_enabled=false');
        expect(calledBody).toContain('only_allow_merge_if_pipeline_succeeds=true');
        expect(calledBody).toContain('only_allow_merge_if_all_discussions_are_resolved=true');
      });

      it('should update project', async () => {
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          json: jest.fn().mockResolvedValue({ id: 1, name: 'updated-name' }),
        } as any);

        const tool = coreToolRegistry.get('manage_project');
        const result = await tool!.handler({
          action: 'update',
          project_id: 'my-group/my-project',
          name: 'updated-name',
          description: 'New description',
        });

        expect(mockEnhancedFetch).toHaveBeenCalledWith(
          'https://gitlab.example.com/api/v4/projects/my-group%2Fmy-project',
          expect.objectContaining({ method: 'PUT' }),
        );
        expect(result).toEqual({ id: 1, name: 'updated-name' });
      });

      it('should handle update project API error', async () => {
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: false,
          status: 403,
          statusText: 'Forbidden',
        } as any);

        const tool = coreToolRegistry.get('manage_project');
        await expect(
          tool!.handler({ action: 'update', project_id: '123', name: 'x' }),
        ).rejects.toThrow('GitLab API error: 403 Forbidden');
      });

      it('should delete project', async () => {
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
        } as any);

        const tool = coreToolRegistry.get('manage_project');
        const result = await tool!.handler({
          action: 'delete',
          project_id: '42',
        });

        expect(mockEnhancedFetch).toHaveBeenCalledWith(
          'https://gitlab.example.com/api/v4/projects/42',
          expect.objectContaining({ method: 'DELETE' }),
        );
        expect(result).toEqual({ success: true, message: 'Project 42 deleted' });
      });

      it('should handle delete project API error', async () => {
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: false,
          status: 404,
          statusText: 'Not Found',
        } as any);

        const tool = coreToolRegistry.get('manage_project');
        await expect(tool!.handler({ action: 'delete', project_id: '999' })).rejects.toThrow(
          'GitLab API error: 404 Not Found',
        );
      });

      it('should archive project', async () => {
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          json: jest.fn().mockResolvedValue({ id: 1, archived: true }),
        } as any);

        const tool = coreToolRegistry.get('manage_project');
        const result = await tool!.handler({
          action: 'archive',
          project_id: 'my-group/my-project',
        });

        expect(mockEnhancedFetch).toHaveBeenCalledWith(
          'https://gitlab.example.com/api/v4/projects/my-group%2Fmy-project/archive',
          expect.objectContaining({ method: 'POST' }),
        );
        expect(result).toEqual({ id: 1, archived: true });
      });

      it('should handle archive project API error', async () => {
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: false,
          status: 403,
          statusText: 'Forbidden',
        } as any);

        const tool = coreToolRegistry.get('manage_project');
        await expect(tool!.handler({ action: 'archive', project_id: '1' })).rejects.toThrow(
          'GitLab API error: 403 Forbidden',
        );
      });

      it('should unarchive project', async () => {
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          json: jest.fn().mockResolvedValue({ id: 1, archived: false }),
        } as any);

        const tool = coreToolRegistry.get('manage_project');
        const result = await tool!.handler({
          action: 'unarchive',
          project_id: '10',
        });

        expect(mockEnhancedFetch).toHaveBeenCalledWith(
          'https://gitlab.example.com/api/v4/projects/10/unarchive',
          expect.objectContaining({ method: 'POST' }),
        );
        expect(result).toEqual({ id: 1, archived: false });
      });

      it('should handle unarchive project API error', async () => {
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: false,
          status: 403,
          statusText: 'Forbidden',
        } as any);

        const tool = coreToolRegistry.get('manage_project');
        await expect(tool!.handler({ action: 'unarchive', project_id: '1' })).rejects.toThrow(
          'GitLab API error: 403 Forbidden',
        );
      });

      it('should transfer project', async () => {
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          json: jest.fn().mockResolvedValue({ id: 1, namespace: { path: 'new-group' } }),
        } as any);

        const tool = coreToolRegistry.get('manage_project');
        const result = await tool!.handler({
          action: 'transfer',
          project_id: 'old-group/project',
          namespace: 'new-group',
        });

        expect(mockEnhancedFetch).toHaveBeenCalledWith(
          'https://gitlab.example.com/api/v4/projects/old-group%2Fproject/transfer',
          expect.objectContaining({ method: 'PUT' }),
        );
        const body = (mockEnhancedFetch.mock.calls[0][1] as { body: string }).body;
        expect(body).toContain('namespace=new-group');
        expect(result).toEqual({ id: 1, namespace: { path: 'new-group' } });
      });

      it('should handle transfer project API error', async () => {
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: false,
          status: 400,
          statusText: 'Bad Request',
        } as any);

        const tool = coreToolRegistry.get('manage_project');
        await expect(
          tool!.handler({ action: 'transfer', project_id: '1', namespace: 'invalid' }),
        ).rejects.toThrow('GitLab API error: 400 Bad Request');
      });

      it('should restore a soft-deleted project', async () => {
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          json: jest.fn().mockResolvedValue({ id: 1, marked_for_deletion_on: null }),
        } as any);

        const tool = coreToolRegistry.get('manage_project');
        const result = await tool!.handler({
          action: 'restore',
          project_id: 'my-group/my-project',
        });

        expect(mockEnhancedFetch).toHaveBeenCalledWith(
          'https://gitlab.example.com/api/v4/projects/my-group%2Fmy-project/restore',
          expect.objectContaining({ method: 'POST' }),
        );
        expect(result).toEqual({ id: 1, marked_for_deletion_on: null });
      });

      it('refuses project restore on GitLab Free before 18.0 but allows it on Premium', async () => {
        // Free 17.11 has the route, but it answers 404 unless a disabled-by-default
        // development flag is on; 18.0 made delayed deletion unconditional on Free.
        const spy = jest.spyOn(ConnectionManager.getInstance(), 'getInstanceInfo');
        try {
          spy.mockReturnValue({ version: '17.11.0', tier: 'free' } as GitLabInstanceInfo);
          const tool = coreToolRegistry.get('manage_project');
          await expect(tool!.handler({ action: 'restore', project_id: '1' })).rejects.toThrow(
            'Project restore on GitLab Free requires GitLab 18.0+',
          );
          expect(mockEnhancedFetch).not.toHaveBeenCalled();

          spy.mockReturnValue({ version: '17.0.0', tier: 'premium' } as GitLabInstanceInfo);
          mockEnhancedFetch.mockResolvedValueOnce(okJson({ id: 1, marked_for_deletion_on: null }));
          await expect(tool!.handler({ action: 'restore', project_id: '1' })).resolves.toEqual({
            id: 1,
            marked_for_deletion_on: null,
          });
        } finally {
          spy.mockRestore();
        }
      });

      it('should surface a 404 when the project is purged or not found', async () => {
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: false,
          status: 404,
          statusText: 'Not Found',
        } as any);

        const tool = coreToolRegistry.get('manage_project');
        await expect(tool!.handler({ action: 'restore', project_id: '1' })).rejects.toThrow(
          'GitLab API error: 404 Not Found',
        );
      });

      it('should reject a malformed restore response that lacks a project id', async () => {
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          json: jest.fn().mockResolvedValue({ unexpected: 'shape' }),
        } as any);

        const tool = coreToolRegistry.get('manage_project');
        await expect(tool!.handler({ action: 'restore', project_id: '1' })).rejects.toThrow(
          'GitLab API error: unexpected restore response shape',
        );
      });
    });

    describe('manage_namespace Handler (update/delete)', () => {
      it('should update group', async () => {
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          json: jest.fn().mockResolvedValue({ id: 5, name: 'Updated Group' }),
        } as any);

        const tool = coreToolRegistry.get('manage_namespace');
        const result = await tool!.handler({
          action: 'update',
          group_id: 'my-group',
          name: 'Updated Group',
          description: 'New description',
          visibility: 'internal',
        });

        expect(mockEnhancedFetch).toHaveBeenCalledWith(
          'https://gitlab.example.com/api/v4/groups/my-group',
          expect.objectContaining({ method: 'PUT' }),
        );
        const body = (mockEnhancedFetch.mock.calls[0][1] as { body: string }).body;
        expect(body).toContain('name=Updated+Group');
        expect(body).toContain('description=New+description');
        expect(body).toContain('visibility=internal');
        expect(result).toEqual({ id: 5, name: 'Updated Group' });
      });

      it('should handle update group API error', async () => {
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: false,
          status: 403,
          statusText: 'Forbidden',
        } as any);

        const tool = coreToolRegistry.get('manage_namespace');
        await expect(
          tool!.handler({ action: 'update', group_id: '123', name: 'x' }),
        ).rejects.toThrow('GitLab API error: 403 Forbidden');
      });

      it('should delete group', async () => {
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
        } as any);

        const tool = coreToolRegistry.get('manage_namespace');
        const result = await tool!.handler({
          action: 'delete',
          group_id: 'old-group',
        });

        expect(mockEnhancedFetch).toHaveBeenCalledWith(
          'https://gitlab.example.com/api/v4/groups/old-group',
          expect.objectContaining({ method: 'DELETE' }),
        );
        expect(result).toEqual({ success: true, message: 'Group old-group deleted' });
      });

      it('should handle delete group API error', async () => {
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: false,
          status: 404,
          statusText: 'Not Found',
        } as any);

        const tool = coreToolRegistry.get('manage_namespace');
        await expect(tool!.handler({ action: 'delete', group_id: 'nonexistent' })).rejects.toThrow(
          'GitLab API error: 404 Not Found',
        );
      });

      it('should encode group_id with special characters', async () => {
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          json: jest.fn().mockResolvedValue({ id: 10 }),
        } as any);

        const tool = coreToolRegistry.get('manage_namespace');
        await tool!.handler({
          action: 'update',
          group_id: 'parent/child-group',
          name: 'Child',
        });

        expect(mockEnhancedFetch).toHaveBeenCalledWith(
          'https://gitlab.example.com/api/v4/groups/parent%2Fchild-group',
          expect.objectContaining({ method: 'PUT' }),
        );
      });

      it('should restore a soft-deleted group', async () => {
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          json: jest.fn().mockResolvedValue({ id: 5, marked_for_deletion_on: null }),
        } as any);

        const tool = coreToolRegistry.get('manage_namespace');
        const result = await tool!.handler({ action: 'restore', group_id: 'my-group' });

        expect(mockEnhancedFetch).toHaveBeenCalledWith(
          'https://gitlab.example.com/api/v4/groups/my-group/restore',
          expect.objectContaining({ method: 'POST' }),
        );
        expect(result).toEqual({ id: 5, marked_for_deletion_on: null });
      });

      it('should surface a 404 when the group is purged or not found', async () => {
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: false,
          status: 404,
          statusText: 'Not Found',
        } as any);

        const tool = coreToolRegistry.get('manage_namespace');
        await expect(tool!.handler({ action: 'restore', group_id: '1' })).rejects.toThrow(
          'GitLab API error: 404 Not Found',
        );
      });

      it('does not double-encode an already URL-encoded subgroup path on restore', async () => {
        mockEnhancedFetch.mockResolvedValueOnce({
          ok: true,
          json: jest.fn().mockResolvedValue({ id: 7 }),
        } as any);

        const tool = coreToolRegistry.get('manage_namespace');
        await tool!.handler({ action: 'restore', group_id: 'parent%2Fchild' });

        expect(mockEnhancedFetch).toHaveBeenCalledWith(
          'https://gitlab.example.com/api/v4/groups/parent%2Fchild/restore',
          expect.objectContaining({ method: 'POST' }),
        );
      });

      it('refuses group restore on GitLab Free before 18.0 but allows Premium and later Free', async () => {
        // Premium had group restore before 16.0; on Free it works from 18.0 (17.11
        // answers 404 unless a disabled-by-default development flag is on).
        const spy = jest.spyOn(ConnectionManager.getInstance(), 'getInstanceInfo');
        try {
          const tool = coreToolRegistry.get('manage_namespace');
          spy.mockReturnValue({ version: '17.11.0', tier: 'free' } as GitLabInstanceInfo);
          await expect(tool!.handler({ action: 'restore', group_id: 'old-group' })).rejects.toThrow(
            'Group restore on GitLab Free requires GitLab 18.0+',
          );
          expect(mockEnhancedFetch).not.toHaveBeenCalled();

          for (const info of [
            { version: '18.0.0', tier: 'free' },
            { version: '17.0.0', tier: 'premium' },
          ]) {
            spy.mockReturnValue(info as GitLabInstanceInfo);
            mockEnhancedFetch.mockResolvedValueOnce(
              okJson({ id: 5, marked_for_deletion_on: null }),
            );
            await expect(
              tool!.handler({ action: 'restore', group_id: 'old-group' }),
            ).resolves.toEqual({ id: 5, marked_for_deletion_on: null });
          }
        } finally {
          spy.mockRestore();
        }
      });
    });

    describe('isActionDenied - additional tools', () => {
      it('should throw when browse_projects action is denied', async () => {
        mockIsActionDenied.mockReturnValueOnce(true);

        const tool = coreToolRegistry.get('browse_projects')!;
        await expect(tool.handler({ action: 'search', q: 'test' })).rejects.toThrow(
          "Action 'search' is not allowed for browse_projects tool",
        );
      });

      it('should throw when browse_namespaces action is denied', async () => {
        mockIsActionDenied.mockReturnValueOnce(true);

        const tool = coreToolRegistry.get('browse_namespaces')!;
        await expect(tool.handler({ action: 'list' })).rejects.toThrow(
          "Action 'list' is not allowed for browse_namespaces tool",
        );
      });

      it('should throw when browse_commits action is denied', async () => {
        mockIsActionDenied.mockReturnValueOnce(true);

        const tool = coreToolRegistry.get('browse_commits')!;
        await expect(tool.handler({ action: 'list', project_id: 'test/project' })).rejects.toThrow(
          "Action 'list' is not allowed for browse_commits tool",
        );
      });

      it('should throw when browse_events action is denied', async () => {
        mockIsActionDenied.mockReturnValueOnce(true);

        const tool = coreToolRegistry.get('browse_events')!;
        await expect(tool.handler({ action: 'user' })).rejects.toThrow(
          "Action 'user' is not allowed for browse_events tool",
        );
      });

      it('should throw when manage_project action is denied', async () => {
        mockIsActionDenied.mockReturnValueOnce(true);

        const tool = coreToolRegistry.get('manage_project')!;
        await expect(tool.handler({ action: 'create', name: 'test' })).rejects.toThrow(
          "Action 'create' is not allowed for manage_project tool",
        );
      });
    });
  });
});
