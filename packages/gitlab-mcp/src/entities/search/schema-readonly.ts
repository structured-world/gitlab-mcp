import { z } from 'zod';
import { PaginationOptionsSchema } from '../shared';
import { requiredId } from '../utils';

// ============================================================================
// Search scopes - what each GitLab search endpoint accepts
// (lib/api/helpers/search_helpers.rb and ee/lib/ee/api/helpers/search_helpers.rb)
// ============================================================================

/** Scopes an instance-wide search accepts. */
const GLOBAL_SCOPES = [
  'projects',
  'groups',
  'issues',
  'work_items',
  'merge_requests',
  'milestones',
  'snippet_titles',
  'users',
  'blobs',
  'commits',
  'wiki_blobs',
  'notes',
] as const;

/** A group search has no snippet_titles scope. */
const GROUP_SCOPES = [
  'projects',
  'groups',
  'issues',
  'work_items',
  'merge_requests',
  'milestones',
  'users',
  'blobs',
  'commits',
  'wiki_blobs',
  'notes',
] as const;

/** A project search has no projects, groups or snippet_titles scope. */
const PROJECT_SCOPES = [
  'issues',
  'work_items',
  'merge_requests',
  'milestones',
  'users',
  'blobs',
  'commits',
  'wiki_blobs',
  'notes',
] as const;

const SCOPE_DESCRIPTION =
  'Search scope determining what type of resources to search. work_items returns every work item type, not only issues (instance-wide from GitLab 18.11; a project or group is searched through its work item listing before that); groups is searched natively from GitLab 19.4 and listed by name before that';

export const SearchScopeSchema = z.enum(GLOBAL_SCOPES).describe(SCOPE_DESCRIPTION);
const GroupSearchScopeSchema = z.enum(GROUP_SCOPES).describe(SCOPE_DESCRIPTION);
const ProjectSearchScopeSchema = z.enum(PROJECT_SCOPES).describe(SCOPE_DESCRIPTION);

/** Work item types the work_items scope can be filtered by. */
export const WORK_ITEM_SEARCH_TYPES = [
  'issue',
  'task',
  'epic',
  'incident',
  'test_case',
  'requirement',
  'objective',
  'key_result',
  'ticket',
] as const;

// ============================================================================
// Base search parameters shared across the keyword search actions
// ============================================================================

const BaseSearchParams = z.object({
  search: z.string().min(1).describe('Search query string (minimum 1 character)'),
  state: z
    .enum(['opened', 'closed', 'merged', 'all'])
    .optional()
    .describe('Filter by state (for issues, work_items and merge_requests scopes)'),
  confidential: z
    .boolean()
    .optional()
    .describe('Filter by confidentiality (for issues and work_items scopes, Premium only)'),
  work_item_types: z
    .array(z.enum(WORK_ITEM_SEARCH_TYPES))
    .min(1)
    .optional()
    .describe('Filter the work_items scope by work item type; only valid with scope work_items'),
  order_by: z.enum(['created_at', 'updated_at']).optional().describe('Sort results by field'),
  sort: z.enum(['asc', 'desc']).optional().describe('Sort direction'),
});

// ============================================================================
// browse_search - CQRS Query Tool (discriminated union schema)
// Actions: global, project, group, semantic
// Uses z.discriminatedUnion() for type-safe action handling.
// ============================================================================

// --- Action: global ---
const GlobalSearchSchema = z
  .object({
    action: z
      .literal('global')
      .describe(
        'Search across the GitLab instance. blobs requires Advanced Search or exact code search; commits, notes and wiki_blobs require Advanced Search. Use project search when unavailable.',
      ),
    scope: SearchScopeSchema,
  })
  .merge(BaseSearchParams)
  .merge(PaginationOptionsSchema);

// --- Action: project ---
const ProjectSearchSchema = z
  .object({
    action: z.literal('project').describe('Search within a specific project'),
    project_id: requiredId.describe(
      "Project ID or URL-encoded path (e.g., 'group/project' or '123')",
    ),
    scope: ProjectSearchScopeSchema,
    ref: z.string().optional().describe('Branch/tag reference for code search (blobs, commits)'),
  })
  .merge(BaseSearchParams)
  .merge(PaginationOptionsSchema);

// --- Action: group ---
const GroupSearchSchema = z
  .object({
    action: z
      .literal('group')
      .describe(
        'Search within a group and its subgroups. blobs requires Advanced Search or exact code search; commits, notes and wiki_blobs require Advanced Search. Use project search when unavailable.',
      ),
    group_id: requiredId.describe("Group ID or URL-encoded path (e.g., 'my-group' or '123')"),
    scope: GroupSearchScopeSchema,
  })
  .merge(BaseSearchParams)
  .merge(PaginationOptionsSchema);

// --- Action: semantic ---
// GitLab rejects a directory path that starts with / or holds a .. segment
// (ee/lib/ee/api/search/semantic_code_search.rb).
const DirectoryPathSchema = z
  .string()
  .min(1)
  .max(100)
  .refine((path) => !path.startsWith('/') && !path.split('/').includes('..'), {
    message: 'directory_path must be relative: no leading / and no .. segments',
  })
  .describe("Restrict the search to files under this relative directory, e.g. 'app/services/'");

const SemanticSearchSchema = z.object({
  action: z
    .literal('semantic')
    .describe(
      "Search a project's code by meaning rather than keywords, through the semantic search GitLab itself provides (Premium or Ultimate with GitLab Duo, GitLab 18.11+, project indexed). Results are grouped by file with matching line ranges and scores. Use project search with scope blobs for exact keyword matches.",
    ),
  project_id: requiredId.describe(
    "Project ID or URL-encoded path (e.g., 'group/project' or '123')",
  ),
  search: z
    .string()
    .min(1)
    .max(1000)
    .describe("Natural language query, e.g. 'authentication middleware'"),
  directory_path: DirectoryPathSchema.optional(),
  limit: z
    .number()
    .int()
    .min(1)
    .max(100)
    .optional()
    .describe(
      "Maximum number of code snippets to return (1-100; omitted, the GitLab version's own default)",
    ),
  knn: z
    .number()
    .int()
    .min(1)
    .max(100)
    .optional()
    .describe('Nearest neighbours GitLab considers; higher improves recall, slower (1-100)'),
});

// --- Discriminated union combining all actions ---
export const BrowseSearchSchema = z.discriminatedUnion('action', [
  GlobalSearchSchema,
  ProjectSearchSchema,
  GroupSearchSchema,
  SemanticSearchSchema,
]);

// ============================================================================
// Type exports
// ============================================================================

export type SearchScope = z.infer<typeof SearchScopeSchema>;
export type BrowseSearchInput = z.infer<typeof BrowseSearchSchema>;
export type GlobalSearchInput = z.infer<typeof GlobalSearchSchema>;
export type ProjectSearchInput = z.infer<typeof ProjectSearchSchema>;
export type GroupSearchInput = z.infer<typeof GroupSearchSchema>;
export type SemanticSearchInput = z.infer<typeof SemanticSearchSchema>;
