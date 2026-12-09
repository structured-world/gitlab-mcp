import { z } from 'zod';
import {
  flexibleBoolean,
  requiredId,
  paginationFields,
  numericId,
  GITLAB_DEFAULT_PER_PAGE,
  GITLAB_MAX_PER_PAGE,
} from '../utils';
import { diffLineFilterFields } from '../line-patterns';

// ============================================================================
// browse_merge_requests - CQRS Query Tool (discriminated union schema)
// Actions: list, get, closing_issues, diffs, conflicts, compare, versions, version
// Uses z.discriminatedUnion() for type-safe action handling.
// Schema pipeline flattens to flat JSON Schema for AI clients that don't support oneOf.
// ============================================================================

// ============================================================================
// Diff Exclusion Pattern Presets
// Used by diffs action to filter out noise from MR diffs
// ============================================================================

/**
 * Common lock file patterns that are auto-generated and don't require manual review.
 * These files typically contain thousands of lines of dependency versioning info.
 */
export const LOCKFILE_PATTERNS = [
  'yarn.lock',
  'package-lock.json',
  'pnpm-lock.yaml',
  'Gemfile.lock',
  'Cargo.lock',
  'poetry.lock',
  'composer.lock',
  'go.sum',
  'Pipfile.lock',
  'bun.lockb',
  'shrinkwrap.yaml',
] as const;

/**
 * Common generated/build output patterns that are compiled or minified.
 * These files are machine-generated and shouldn't need code review.
 * Directory patterns match at repo root; extension patterns match anywhere.
 */
export const GENERATED_PATTERNS = [
  'dist/**',
  'build/**',
  '.next/**',
  '.nuxt/**',
  '.output/**',
  'coverage/**',
  '**/*.min.js',
  '**/*.min.css',
  '**/*.map',
  '**/*.js.map',
  '**/*.css.map',
] as const;

/**
 * Export presets for documentation and external use.
 */
export const DIFF_EXCLUSION_PRESETS = {
  lockfiles: LOCKFILE_PATTERNS,
  generated: GENERATED_PATTERNS,
} as const;

// --- Shared fields ---
const projectIdField = requiredId.describe('Project ID or URL-encoded path');
const mergeRequestIidField = numericId.describe('Internal MR ID unique to project');

// --- Shared optional fields for get/diffs actions ---
const includeDivergedCommitsCountField = flexibleBoolean
  .optional()
  .describe('Include count of commits the source branch is behind target');
const includeRebaseInProgressField = flexibleBoolean
  .optional()
  .describe('Check if MR is currently being rebased');

// --- Shared not filter schema for list action ---
const NotFilterSchema = z
  .object({
    labels: z.union([z.string(), z.array(z.string())]).optional(),
    milestone: z.string().optional(),
    author_id: z.number().optional(),
    author_username: z.string().optional(),
    assignee_id: z.number().optional(),
    assignee_username: z.string().optional(),
    my_reaction_emoji: z.string().optional(),
  })
  .describe('Exclusion filters');

// --- Action: list ---
// Note: .passthrough() preserves unknown fields for superRefine validation
const ListMergeRequestsSchema = z
  .object({
    action: z.literal('list').describe('List merge requests with filtering'),
    project_id: z.coerce
      .string()
      .optional()
      .describe('Project ID or URL-encoded path. Optional for cross-project search.'),
    group_id: z.coerce
      .string()
      .optional()
      .describe(
        "Group ID or path: lists the merge requests of the group's projects and its subgroups'. Not combined with project_id.",
      ),
    state: z
      .enum(['opened', 'closed', 'locked', 'merged', 'all'])
      .optional()
      .describe('MR state filter'),
    order_by: z
      .enum(['created_at', 'updated_at', 'title', 'priority'])
      .optional()
      .describe('Sort field'),
    sort: z.enum(['asc', 'desc']).optional().describe('Sort direction'),
    milestone: z.string().optional().describe('Filter by milestone title. Use "None" or "Any".'),
    view: z.enum(['simple', 'full']).optional().describe('Response detail level'),
    labels: z
      .union([z.string(), z.array(z.string())])
      .optional()
      .describe('Filter by labels'),
    with_labels_details: flexibleBoolean.optional().describe('Return full label objects'),
    with_merge_status_recheck: flexibleBoolean
      .optional()
      .describe('Trigger async recheck of merge status'),
    created_after: z.string().optional().describe('Filter MRs created after (ISO 8601)'),
    created_before: z.string().optional().describe('Filter MRs created before (ISO 8601)'),
    updated_after: z.string().optional().describe('Filter MRs modified after (ISO 8601)'),
    updated_before: z.string().optional().describe('Filter MRs modified before (ISO 8601)'),
    scope: z.enum(['created_by_me', 'assigned_to_me', 'all']).optional().describe('Filter scope'),
    author_id: z.number().optional().describe("Filter by author's user ID"),
    author_username: z.string().optional().describe("Filter by author's username"),
    assignee_id: z.number().optional().describe("Filter by assignee's user ID"),
    assignee_username: z.string().optional().describe("Filter by assignee's username"),
    my_reaction_emoji: z.string().optional().describe("Filter MRs you've reacted to"),
    source_branch: z.string().optional().describe('Filter by source branch'),
    target_branch: z.string().optional().describe('Filter by target branch'),
    search: z.string().optional().describe('Text search in title/description'),
    in: z.enum(['title', 'description', 'title,description']).optional().describe('Search scope'),
    wip: z.enum(['yes', 'no']).optional().describe('Draft/WIP filter'),
    not: NotFilterSchema.optional(),
    environment: z.string().optional().describe('Filter by deployment environment'),
    deployed_before: z.string().optional().describe('Filter MRs deployed before'),
    deployed_after: z.string().optional().describe('Filter MRs deployed after'),
    approved_by_ids: z.array(z.string()).optional().describe('Filter MRs approved by user IDs'),
    approved_by_usernames: z
      .array(z.string())
      .optional()
      .describe('Filter MRs approved by usernames'),
    reviewer_id: z.number().optional().describe('Filter by reviewer user ID'),
    reviewer_username: z.string().optional().describe('Filter by reviewer username'),
    with_api_entity_associations: flexibleBoolean
      .optional()
      .describe('Include extra API associations'),
    ...paginationFields(),
  })
  .passthrough();

// --- Action: get ---
/** Facets `get` can add to the merge request on request. */
export const MERGE_REQUEST_FACETS = ['commits', 'pipelines', 'review'] as const;

const facetPageField = (facet: string) =>
  z
    .number()
    .int()
    .min(1)
    .optional()
    .describe(`Page of ${facet} to return (default: 1); needs '${facet}' in include`);
const facetPageSizeField = (facet: string) =>
  z
    .number()
    .int()
    .min(1)
    .max(GITLAB_MAX_PER_PAGE)
    .optional()
    .describe(
      `Number of ${facet} per page (default: ${GITLAB_DEFAULT_PER_PAGE}, max: ${GITLAB_MAX_PER_PAGE}); needs '${facet}' in include`,
    );

// Note: .passthrough() preserves unknown fields for superRefine validation
const GetMergeRequestByIidSchema = z
  .object({
    action: z.literal('get').describe('Get single MR by IID or branch name'),
    project_id: projectIdField,
    merge_request_iid: mergeRequestIidField
      .optional()
      .describe('Internal MR ID. Required unless branch_name provided.'),
    branch_name: z.string().optional().describe('Find MR by its source branch name'),
    include_diverged_commits_count: includeDivergedCommitsCountField,
    include_rebase_in_progress: includeRebaseInProgressField,
    include: z
      .array(z.enum(MERGE_REQUEST_FACETS))
      .min(1)
      .optional()
      .describe(
        "Facets returned under 'facets' besides the MR: commits (a page of the MR's own commits), pipelines (a page of the MR's pipelines, each with its project), review (reviewers with their review state, approvals, resolvable and resolved discussion counts). Default: the MR only.",
      ),
    commits_page: facetPageField('commits'),
    commits_per_page: facetPageSizeField('commits'),
    pipelines_page: facetPageField('pipelines'),
    pipelines_per_page: facetPageSizeField('pipelines'),
  })
  .passthrough();

// --- Action: closing_issues ---
const ClosingIssuesSchema = z
  .object({
    action: z
      .literal('closing_issues')
      .describe(
        'Read one page of visible issues GitLab would close on merge; does not close issues',
      ),
    project_id: projectIdField,
    merge_request_iid: mergeRequestIidField,
    ...paginationFields(),
  })
  .passthrough();

// --- Action: diffs ---
// Note: .passthrough() preserves unknown fields for superRefine validation
const DiffsMergeRequestSchema = z
  .object({
    action: z.literal('diffs').describe('Get file changes/diffs for an MR'),
    project_id: projectIdField,
    merge_request_iid: mergeRequestIidField,
    include_diverged_commits_count: includeDivergedCommitsCountField,
    include_rebase_in_progress: includeRebaseInProgressField,
    // File exclusion options to reduce noise in diffs
    exclude_patterns: z
      .array(z.string())
      .optional()
      .describe("Custom glob patterns to exclude (e.g., ['vendor/**', '*.generated.ts'])"),
    exclude_lockfiles: flexibleBoolean
      .optional()
      .describe(
        'Exclude common lock files: yarn.lock, package-lock.json, Cargo.lock, etc. (default: false)',
      ),
    exclude_generated: flexibleBoolean
      .optional()
      .describe(
        'Exclude build output and minified files: dist/**, **/*.min.js, **/*.map, etc. (default: false)',
      ),
    // Applied after the path filters above.
    ...diffLineFilterFields,
    ...paginationFields(),
  })
  .passthrough();

// --- Action: conflicts ---
const ConflictsMergeRequestSchema = z
  .object({
    action: z
      .literal('conflicts')
      .describe(
        "Read why an MR cannot merge: GitLab's conflict status and, for each conflicting file, its paths and the regions between conflict markers; reads only, never resolves",
      ),
    project_id: projectIdField,
    merge_request_iid: mergeRequestIidField,
    file_path: z
      .string()
      .min(1)
      .optional()
      .describe('Return only the conflicting file with this source or target path'),
    context_lines: z
      .number()
      .int()
      .min(0)
      .max(20)
      .optional()
      .describe('Unchanged lines shown around each conflict region (default: 3)'),
  })
  .passthrough();

// --- Action: compare ---
// Note: .passthrough() preserves unknown fields for superRefine validation
const CompareMergeRequestSchema = z
  .object({
    action: z.literal('compare').describe('Compare two branches or commits'),
    project_id: projectIdField,
    from: z.string().describe('Source reference: branch name or commit SHA'),
    to: z.string().describe('Target reference: branch name or commit SHA'),
    straight: flexibleBoolean
      .optional()
      .describe('true=straight diff, false=three-way diff from common ancestor'),
    ...diffLineFilterFields,
  })
  .passthrough();

// --- Action: versions ---
// Lists all diff versions of an MR. Each push creates a new version.
// Note: .passthrough() preserves unknown fields for superRefine validation
const ListMergeRequestVersionsSchema = z
  .object({
    action: z
      .literal('versions')
      .describe('List all diff versions of an MR (each push creates a version)'),
    project_id: projectIdField,
    merge_request_iid: mergeRequestIidField,
    ...paginationFields(),
  })
  .passthrough();

// --- Action: version ---
// Gets specific MR diff version with file changes
// Note: .passthrough() preserves unknown fields for superRefine validation
const GetMergeRequestVersionSchema = z
  .object({
    action: z.literal('version').describe('Get specific MR diff version with file changes'),
    project_id: projectIdField,
    merge_request_iid: mergeRequestIidField,
    version_id: numericId.describe('Diff version ID from versions list'),
  })
  .passthrough();

// --- Discriminated union combining all actions ---
// Note: GetMergeRequestSchema uses .refine() which doesn't work with discriminatedUnion directly,
// so we use a two-step approach: discriminatedUnion for base validation, then refinement
const BrowseMergeRequestsBaseSchema = z.discriminatedUnion('action', [
  ListMergeRequestsSchema,
  GetMergeRequestByIidSchema,
  ClosingIssuesSchema,
  DiffsMergeRequestSchema,
  ConflictsMergeRequestSchema,
  CompareMergeRequestSchema,
  ListMergeRequestVersionsSchema,
  GetMergeRequestVersionSchema,
]);

// Action-specific field sets for strict validation
const listOnlyFields = [
  'group_id',
  'state',
  'order_by',
  'sort',
  'milestone',
  'view',
  'labels',
  'with_labels_details',
  'with_merge_status_recheck',
  'created_after',
  'created_before',
  'updated_after',
  'updated_before',
  'scope',
  'author_id',
  'author_username',
  'assignee_id',
  'assignee_username',
  'my_reaction_emoji',
  'source_branch',
  'target_branch',
  'search',
  'in',
  'wip',
  'not',
  'environment',
  'deployed_before',
  'deployed_after',
  'approved_by_ids',
  'approved_by_usernames',
  'reviewer_id',
  'reviewer_username',
  'with_api_entity_associations',
];
const compareOnlyFields = ['from', 'to', 'straight'];
const getOnlyFields = ['merge_request_iid', 'branch_name'];
const versionOnlyFields = ['version_id'];
const diffsOnlyFields = ['exclude_patterns', 'exclude_lockfiles', 'exclude_generated'];
const conflictsOnlyFields = ['file_path', 'context_lines'];
/** Paging fields of each facet; each one needs its facet in include. */
const facetPagingFields: Record<string, (typeof MERGE_REQUEST_FACETS)[number]> = {
  commits_page: 'commits',
  commits_per_page: 'commits',
  pipelines_page: 'pipelines',
  pipelines_per_page: 'pipelines',
};
const facetFields = ['include', ...Object.keys(facetPagingFields)];
const diffLineFields = Object.keys(diffLineFilterFields);
// Fields from get/diffs actions that are invalid for versions/version actions
// - branch_name: get-only
// - include_diverged_commits_count, include_rebase_in_progress: get and diffs
const fieldsInvalidForVersionActions = [
  'branch_name',
  'include_diverged_commits_count',
  'include_rebase_in_progress',
];

// Apply refinement for 'get' action validation and action-specific field validation
export const BrowseMergeRequestsSchema = BrowseMergeRequestsBaseSchema.refine(
  (data) => {
    if (data.action === 'get') {
      return data.merge_request_iid !== undefined || data.branch_name !== undefined;
    }
    return true;
  },
  {
    message: "Either merge_request_iid or branch_name must be provided for 'get' action",
    path: ['merge_request_iid'],
  },
).superRefine((data, ctx) => {
  const input = data as Record<string, unknown>;

  // A listing reads one project or one group; naming both would have the scope check read a
  // group the listing never uses.
  if (data.action === 'list' && data.project_id !== undefined && data.group_id !== undefined) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "'group_id' cannot be combined with 'project_id'",
      path: ['group_id'],
    });
  }

  // GitLab's merge request listings take no access level filter (lib/api/merge_requests.rb,
  // merge_requests_helpers.rb) and drop it silently; passed on, every merge request would
  // come back as if filtered.
  if ('min_access_level' in input && input.min_access_level !== undefined) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message:
        "'min_access_level' is not a filter of merge request listings; GitLab applies it to project listings only",
      path: ['min_access_level'],
    });
  }

  // Check for list-only fields used in non-list actions
  if (data.action !== 'list') {
    for (const field of listOnlyFields) {
      if (field in input && input[field] !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `'${field}' is only valid for 'list' action`,
          path: [field],
        });
      }
    }
  }

  // Check for compare-only fields used in non-compare actions
  if (data.action !== 'compare') {
    for (const field of compareOnlyFields) {
      if (field in input && input[field] !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `'${field}' is only valid for 'compare' action`,
          path: [field],
        });
      }
    }
  }

  // Check for get-only fields (merge_request_iid, branch_name) used in list action
  if (data.action === 'list') {
    for (const field of getOnlyFields) {
      if (field in input && input[field] !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `'${field}' is only valid for 'get' action`,
          path: [field],
        });
      }
    }
  }

  // Check for version-only fields used in non-version actions
  if (data.action !== 'version') {
    for (const field of versionOnlyFields) {
      if (field in input && input[field] !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `'${field}' is only valid for 'version' action`,
          path: [field],
        });
      }
    }
  }

  // Check for diffs-only fields used in non-diffs actions
  if (data.action !== 'diffs') {
    for (const field of diffsOnlyFields) {
      if (field in input && input[field] !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `'${field}' is only valid for 'diffs' action`,
          path: [field],
        });
      }
    }
  }

  if (data.action !== 'get') {
    for (const field of facetFields) {
      if (field in input && input[field] !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `'${field}' is only valid for 'get' action`,
          path: [field],
        });
      }
    }
  } else {
    // A page of a facet that was not asked for would be silently ignored.
    for (const [field, facet] of Object.entries(facetPagingFields)) {
      if (input[field] !== undefined && !data.include?.includes(facet)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `'${field}' needs '${facet}' in include`,
          path: [field],
        });
      }
    }
  }

  if (data.action !== 'conflicts') {
    for (const field of conflictsOnlyFields) {
      if (field in input && input[field] !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `'${field}' is only valid for 'conflicts' action`,
          path: [field],
        });
      }
    }
  }

  if (data.action !== 'diffs' && data.action !== 'compare') {
    for (const field of diffLineFields) {
      if (field in input && input[field] !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `'${field}' is only valid for 'diffs' and 'compare' actions`,
          path: [field],
        });
      }
    }
  }

  // Check for get/diffs shared fields used in versions/version actions
  if (
    data.action === 'versions' ||
    data.action === 'version' ||
    data.action === 'closing_issues' ||
    data.action === 'conflicts'
  ) {
    for (const field of fieldsInvalidForVersionActions) {
      if (field in input && input[field] !== undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `'${field}' is not valid for '${data.action}' action`,
          path: [field],
        });
      }
    }
  }
});

// ============================================================================
// browse_mr_discussions - CQRS Query Tool (discriminated union schema)
// Actions: list, drafts, draft
// Uses z.discriminatedUnion() for type-safe action handling.
// Schema pipeline flattens to flat JSON Schema for AI clients that don't support oneOf.
// ============================================================================

// --- Action: list ---
const ListMrDiscussionsSchema = z.object({
  action: z.literal('list').describe('List all discussion threads on an MR'),
  project_id: projectIdField,
  merge_request_iid: mergeRequestIidField,
  ...paginationFields(),
});

// --- Action: drafts ---
const ListDraftNotesSchema = z.object({
  action: z.literal('drafts').describe('List unpublished draft notes on an MR'),
  project_id: projectIdField,
  merge_request_iid: mergeRequestIidField,
});

// --- Action: draft ---
const GetDraftNoteSchema = z.object({
  action: z.literal('draft').describe('Get single draft note details'),
  project_id: projectIdField,
  merge_request_iid: mergeRequestIidField,
  draft_note_id: numericId.describe('Unique identifier of the draft note'),
});

// --- Discriminated union combining all actions ---
export const BrowseMrDiscussionsSchema = z.discriminatedUnion('action', [
  ListMrDiscussionsSchema,
  ListDraftNotesSchema,
  GetDraftNoteSchema,
]);

// ============================================================================
// Export type definitions
// ============================================================================

export type BrowseMergeRequestsInput = z.infer<typeof BrowseMergeRequestsSchema>;
export type BrowseMrDiscussionsInput = z.infer<typeof BrowseMrDiscussionsSchema>;
