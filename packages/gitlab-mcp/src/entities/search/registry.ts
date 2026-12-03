import * as z from 'zod';
import {
  BrowseSearchSchema,
  type BrowseSearchInput,
  type GlobalSearchInput,
  type GroupSearchInput,
  type ProjectSearchInput,
  type SemanticSearchInput,
} from './schema-readonly';
import { ToolRegistry, EnhancedToolDefinition } from '../../types';
import { assertActionAllowed } from '../utils';
import { gitlab, GitLabApiError, paths, toQuery } from '../../utils/gitlab-api';
import { stripProjectSecrets } from '../core/project-response';
import { StructuredToolError } from '../../utils/error-handler';
import { currentInstance, instanceAtLeast } from '../instance-version';
import { searchWorkItemsByListing, WORK_ITEMS_MIN_VERSION } from './work-items-listing';

// GitLab 16.0 lib/api/helpers.rb:521-522 wraps object errors in message;
// the REST client serializes that object with JSON.stringify.
// Match complete messages so quoted query text is not mistaken for a backend refusal.
const UNAVAILABLE_SCOPE_ERRORS = new Set(
  [
    'scope does not have a valid value',
    'Scope not supported without Elasticsearch!',
    'Scope supported only with advanced search',
    'Scope supported only with advanced search or exact code search',
  ].flatMap((message) => [message, JSON.stringify({ error: message })]),
);

/** The groups scope of instance and group search (lib/api/helpers/search_helpers.rb, 19.4). */
const GROUPS_SCOPE_MIN_VERSION = '19.4';

/**
 * GitLab's answer when its semantic search is not set up on the instance:
 * not_found!('Semantic code search is not available') in
 * ee/lib/ee/api/search/semantic_code_search.rb, rendered by lib/api/helpers.rb#not_found!.
 */
const SEMANTIC_UNAVAILABLE = '404 Semantic code search is not available Not Found';

/** GitLab's semantic search answer: its confidence and the matching files. */
const SemanticAnswerSchema = z.object({
  confidence: z.unknown().optional(),
  results: z.array(z.unknown()),
});

type KeywordSearchInput = GlobalSearchInput | GroupSearchInput | ProjectSearchInput;

/** Cross-project search availability depends on the configured search backend, not only tier. */
function throwSearchError(error: unknown, input: BrowseSearchInput): never {
  if (input.action === 'semantic') throwSemanticError(error, input);
  const { scope } = input;
  // GitLab 16.0 ee/lib/ee/api/search.rb:19-27; newer releases also allow exact code search.
  if (
    error instanceof GitLabApiError &&
    error.status === 400 &&
    input.action !== 'project' &&
    (scope === 'blobs' || scope === 'commits' || scope === 'notes' || scope === 'wiki_blobs') &&
    UNAVAILABLE_SCOPE_ERRORS.has(error.details)
  ) {
    const backend = scope === 'blobs' ? 'Advanced Search or exact code search' : 'Advanced Search';
    const suggestedFix = `Use browse_search with action 'project', project_id and scope '${scope}' to search within one project.`;
    throw new StructuredToolError({
      error_code: 'API_ERROR',
      tool: 'browse_search',
      action: input.action,
      http_status: error.status,
      message: `GitLab rejected ${input.action} scope '${scope}': ${backend} is unavailable for this search.`,
      suggested_fix: suggestedFix,
      gitlab_error: error.details,
    });
  }
  throw error;
}

/**
 * A semantic search GitLab cannot serve is reported apart from a search that found nothing:
 * the feature is not set up on the instance (404 with its own message), or the project has
 * no embeddings yet (422, with the indexing state GitLab gives).
 */
function throwSemanticError(error: unknown, input: SemanticSearchInput): never {
  if (!(error instanceof GitLabApiError)) throw error;
  if (error.status === 404 && error.details === SEMANTIC_UNAVAILABLE) {
    throw new StructuredToolError({
      error_code: 'API_ERROR',
      tool: 'browse_search',
      action: 'semantic',
      http_status: 404,
      message:
        'Semantic code search is not available on this GitLab instance: it needs Premium or Ultimate, GitLab Duo, and semantic search set up and indexing by an administrator.',
      suggested_fix: `Use browse_search with action 'project', project_id '${input.project_id}' and scope 'blobs' for a keyword search of the code.`,
      gitlab_error: error.details,
    });
  }
  if (error.status === 422) {
    throw new StructuredToolError({
      error_code: 'API_ERROR',
      tool: 'browse_search',
      action: 'semantic',
      http_status: 422,
      message: `Project '${input.project_id}' cannot be searched semantically yet: ${error.details || 'it has no embeddings'}.`,
      suggested_fix: `Retry in a few minutes if indexing has started, or use browse_search with action 'project' and scope 'blobs' for a keyword search.`,
      gitlab_error: error.details,
    });
  }
  throw error;
}

/** A keyword search option GitLab would ignore for this scope is refused, not dropped. */
function assertWorkItemOptions(input: KeywordSearchInput): void {
  if (input.work_item_types !== undefined && input.scope !== 'work_items') {
    throw new StructuredToolError({
      error_code: 'VALIDATION_ERROR',
      tool: 'browse_search',
      action: input.action,
      message: `work_item_types filters only the work_items scope, not '${input.scope}'.`,
      suggested_fix: "Use scope 'work_items' with work_item_types, or leave work_item_types out.",
    });
  }
  // A project or group search is answered from the work item listing before 18.11; no
  // listing spans the instance, and issues are not the every-type results this scope promises.
  if (
    input.action === 'global' &&
    input.scope === 'work_items' &&
    !instanceAtLeast(WORK_ITEMS_MIN_VERSION)
  ) {
    throw new StructuredToolError({
      error_code: 'VERSION_RESTRICTED',
      tool: 'browse_search',
      action: input.action,
      message: `An instance-wide work_items search needs GitLab ${WORK_ITEMS_MIN_VERSION}+.`,
      suggested_fix:
        "Search a project or group with scope 'work_items', or use scope 'issues' for issues only.",
      widget: 'work_items search scope',
      parameter: 'scope',
      required_version: WORK_ITEMS_MIN_VERSION,
      detected_version: currentInstance()?.version ?? 'unknown',
    });
  }
}

/** The keyword search query: the call's filters, with the work item types as `type[]`. */
function keywordQuery(input: KeywordSearchInput, omit: string[]): ReturnType<typeof toQuery> {
  const { work_item_types, ...rest } = input;
  const filters: Record<string, unknown> = rest;
  return {
    ...toQuery(filters, ['action', ...omit]),
    ...(work_item_types && { type: work_item_types }),
  };
}

/**
 * A search of groups before GitLab 19.4, which has no groups search scope: the groups the
 * account sees (or the group's descendants) matching the search, from the group listing,
 * which orders them by name. all_available widens the listing from member groups (its
 * default for a non-administrator) to every accessible group, as search does.
 */
async function listGroupsMatching(input: GlobalSearchInput | GroupSearchInput): Promise<unknown> {
  const { search, page, per_page, order_by, sort } = input;
  const path =
    input.action === 'group' ? `${paths.group(input.group_id)}/descendant_groups` : 'groups';
  const results = await gitlab.get<unknown[]>(path, {
    query: { search, all_available: true, page, per_page },
  });
  const unordered = order_by !== undefined || sort !== undefined;
  return {
    ...(input.action === 'group' && { group_id: input.group_id }),
    scope: 'groups',
    count: results.length,
    results,
    ...(unordered && {
      partial: true,
      message: `GitLab before ${GROUPS_SCOPE_MIN_VERSION} has no groups search; matching groups are listed by name, so order_by and sort are not applied.`,
    }),
  };
}

/**
 * Search tools registry - 1 read-only CQRS tool
 *
 * browse_search (Query): global, project, group, semantic
 *
 * Search is read-only by design - no manage_search tool needed.
 */
export const searchToolRegistry: ToolRegistry = new Map<string, EnhancedToolDefinition>([
  // ============================================================================
  // browse_search - CQRS Query Tool (discriminated union schema)
  // TypeScript automatically narrows types in each switch case
  // ============================================================================
  [
    'browse_search',
    {
      name: 'browse_search',
      projectableActions: ['global', 'project', 'group', 'semantic'],
      description:
        "Search across GitLab resources globally or within a scope. Actions: global (entire instance), project (within specific project), group (within specific group), semantic (a project's code by meaning, through GitLab's own semantic search). Searchable: projects, groups, issues, work_items (every work item type), merge_requests, milestones, users, blobs (code), commits, wiki_blobs, notes.",
      inputSchema: z.toJSONSchema(BrowseSearchSchema),
      requirements: {
        default: { tier: 'free' },
        actions: {
          group: { tier: 'free', notes: 'Group-scoped search' },
          // ee/lib/ee/api/search/semantic_code_search.rb, introduced in 18.11 behind a
          // feature flag enabled by default; GitLab Duo is required on top of the tier.
          semantic: {
            tier: 'premium',
            minVersion: '18.11',
            notes: 'Semantic code search, needs GitLab Duo and an indexed project',
          },
        },
      },
      gate: { envVar: 'USE_SEARCH', defaultValue: true },
      handler: async (args: unknown): Promise<unknown> => {
        const input = BrowseSearchSchema.parse(args);

        assertActionAllowed('browse_search', input.action);
        if (input.action !== 'semantic') assertWorkItemOptions(input);

        try {
          switch (input.action) {
            case 'global': {
              const { scope } = input;
              if (scope === 'groups' && !instanceAtLeast(GROUPS_SCOPE_MIN_VERSION)) {
                return await listGroupsMatching(input);
              }

              // Global search endpoint
              const results = await gitlab.get<unknown[]>('search', {
                query: { ...keywordQuery(input, ['scope']), scope },
              });

              return {
                scope,
                count: results.length,
                results: scope === 'projects' ? stripProjectSecrets(results) : results,
              };
            }

            case 'project': {
              const { project_id, scope, ref } = input;
              if (scope === 'work_items' && !instanceAtLeast(WORK_ITEMS_MIN_VERSION)) {
                return await searchWorkItemsByListing(input);
              }

              // Project-scoped search endpoint
              const results = await gitlab.get<unknown[]>(`${paths.project(project_id)}/search`, {
                query: {
                  ...keywordQuery(input, ['project_id', 'scope', 'ref']),
                  scope,
                  ...(ref && { ref }),
                },
              });

              return {
                project_id,
                scope,
                count: results.length,
                results,
              };
            }

            case 'group': {
              const { group_id, scope } = input;
              if (scope === 'groups' && !instanceAtLeast(GROUPS_SCOPE_MIN_VERSION)) {
                return await listGroupsMatching(input);
              }
              if (scope === 'work_items' && !instanceAtLeast(WORK_ITEMS_MIN_VERSION)) {
                return await searchWorkItemsByListing(input);
              }

              // Group-scoped search endpoint
              const results = await gitlab.get<unknown[]>(`${paths.group(group_id)}/search`, {
                query: { ...keywordQuery(input, ['group_id', 'scope']), scope },
              });

              return {
                group_id,
                scope,
                count: results.length,
                results: scope === 'projects' ? stripProjectSecrets(results) : results,
              };
            }

            case 'semantic': {
              const { project_id, search, directory_path, limit, knn } = input;
              // Sent only to the configured instance: GitLab's own semantic provider searches.
              const parsed = SemanticAnswerSchema.safeParse(
                await gitlab.get<unknown>(`${paths.project(project_id)}/search/semantic`, {
                  query: { q: search, directory_path, limit, knn },
                }),
              );
              // An answer without its result list is not reported as a search with no matches.
              if (!parsed.success) {
                throw new StructuredToolError({
                  error_code: 'API_ERROR',
                  tool: 'browse_search',
                  action: 'semantic',
                  http_status: 200,
                  message: `GitLab answered the semantic search of '${project_id}' without a result list, so whether anything matched is unknown.`,
                  suggested_fix: `Retry, or use browse_search with action 'project' and scope 'blobs' for a keyword search.`,
                });
              }
              const { confidence, results } = parsed.data;
              return {
                project_id,
                confidence,
                count: results.length,
                results,
              };
            }

            /* istanbul ignore next -- unreachable with Zod discriminatedUnion */
            default:
              throw new Error(`Unknown action: ${(input as { action: string }).action}`);
          }
        } catch (error) {
          throwSearchError(error, input);
        }
      },
    },
  ],
]);

/**
 * Get read-only tool names from the registry
 * Search is entirely read-only, so all tools are read-only
 */
export function getSearchReadOnlyToolNames(): string[] {
  return ['browse_search'];
}

/**
 * Get all tool definitions from the registry
 */
export function getSearchToolDefinitions(): EnhancedToolDefinition[] {
  return Array.from(searchToolRegistry.values());
}

/**
 * Get filtered tools based on read-only mode
 * Since search is read-only, this always returns all tools
 */
export function getFilteredSearchTools(readOnlyMode: boolean = false): EnhancedToolDefinition[] {
  // Search is always read-only, so readOnlyMode doesn't affect filtering
  void readOnlyMode;
  return getSearchToolDefinitions();
}
