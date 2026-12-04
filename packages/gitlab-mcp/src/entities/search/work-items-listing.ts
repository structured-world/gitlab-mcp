import { gql } from 'graphql-tag';
import type { TypedDocumentNode } from '@graphql-typed-document-node/core';
import type { GroupSearchInput, ProjectSearchInput } from './schema-readonly';
import { ConnectionManager } from '../../services/ConnectionManager';
import { getGitLabApiUrlFromContext } from '../../oauth/token-context';
import { gitlab, paths } from '../../utils/gitlab-api';
import { canonicalProjectPath } from '../../utils/api-path';
import { extractSimpleId } from '../../utils/idConversion';
import { StructuredToolError } from '../../utils/error-handler';
import { currentInstance, graphqlSupports } from '../instance-version';

/** The work_items search scope (lib/api/helpers/search_helpers.rb, 18.11). */
export const WORK_ITEMS_MIN_VERSION = '18.11';

/** Upstream page size while filtering locally: GitLab's maximum page. */
const LOCAL_SCAN_PAGE_SIZE = 100;
/** Upstream pages read per call while filtering locally, before a partial page is returned. */
const LOCAL_SCAN_PAGES = 10;

type ListingSearchInput = ProjectSearchInput | GroupSearchInput;
type Owner = 'project' | 'group';

interface ListedWorkItem {
  id: string;
  iid: string;
  title: string;
  description?: string | null;
  state: string;
  confidential?: boolean;
  workItemType?: { name: string } | null;
  createdAt?: string;
  updatedAt?: string;
  closedAt?: string | null;
  webUrl?: string | null;
  project?: { id: string } | null;
  namespace?: { id: string } | null;
  reference?: string;
}

interface ListedPage {
  nodes: ListedWorkItem[];
  pageInfo: { hasNextPage: boolean; endCursor?: string | null };
}

type ListingResult = Partial<Record<Owner, { id: string; workItems: ListedPage | null } | null>>;

interface ListingVariables {
  fullPath: string;
  search: string;
  types?: string[];
  state?: 'opened' | 'closed';
  sort: string;
  confidential?: boolean;
  first: number;
  after?: string;
}

const documents = new Map<string, TypedDocumentNode<ListingResult, ListingVariables>>();

/**
 * The listing query of one owner. Only the arguments in use appear in it, because a
 * missing argument would be dropped from the document and its filter lost; the caller
 * checks each one against the instance schema first.
 */
function listingDocument(
  owner: Owner,
  confidential: boolean,
): TypedDocumentNode<ListingResult, ListingVariables> {
  const key = `${owner}:${confidential}`;
  let document = documents.get(key);
  if (!document) {
    const confidentialVar = confidential ? ' $confidential: Boolean' : '';
    const confidentialArg = confidential ? ', confidential: $confidential' : '';
    // A group search covers its subgroups and projects, as the search scope does.
    const descendantsArg = owner === 'group' ? ', includeDescendants: true' : '';
    document = gql(`
      query SearchWorkItemsByListing(
        $fullPath: ID! $search: String $types: [IssueType!] $state: IssuableState
        $sort: WorkItemSort $first: Int $after: String${confidentialVar}
      ) {
        ${owner}(fullPath: $fullPath) {
          id
          workItems(
            search: $search, types: $types, state: $state, sort: $sort,
            first: $first, after: $after${confidentialArg}${descendantsArg}
          ) {
            nodes {
              id
              iid
              title
              description
              state
              confidential
              workItemType { name }
              createdAt
              updatedAt
              closedAt
              webUrl
              project { id }
              namespace { id }
              reference(full: true)
            }
            pageInfo { hasNextPage endCursor }
          }
        }
      }
    `);
    documents.set(key, document);
  }
  return document;
}

/** A refusal for what this instance's work item listing cannot do. */
function refuse(input: ListingSearchInput, message: string, parameter: string): never {
  throw new StructuredToolError({
    error_code: 'VERSION_RESTRICTED',
    tool: 'browse_search',
    action: input.action,
    message,
    suggested_fix:
      "Use scope 'issues' for issues only, or browse_work_items to list work items of a project or group.",
    widget: 'work_items search scope',
    parameter,
    required_version: WORK_ITEMS_MIN_VERSION,
    detected_version: currentInstance()?.version ?? 'unknown',
  });
}

/** The full path GraphQL needs; a numeric id is resolved through REST. */
async function fullPathOf(owner: Owner, id: string): Promise<string> {
  const path = canonicalProjectPath(id);
  if (!/^\d+$/.test(path)) return path;
  if (owner === 'project') {
    const project = await gitlab.get<{ path_with_namespace: string }>(paths.project(path));
    return project.path_with_namespace;
  }
  const group = await gitlab.get<{ full_path: string }>(paths.group(path));
  return group.full_path;
}

/**
 * The listing state of a search state. GitLab's issuable finder reads merged as closed
 * for records without a merged state (app/finders/issuable_finder.rb#by_state).
 */
function listingState(state: ListingSearchInput['state']): 'opened' | 'closed' | undefined {
  if (state === 'opened') return 'opened';
  if (state === 'closed' || state === 'merged') return 'closed';
  return undefined;
}

/**
 * One listed work item in the shape of a search result, with the owner fields a working
 * scope keeps group search rows by: its project, or for a group's own item its group, and
 * its full reference. A project item's namespace is its project namespace, not a group.
 */
function toSearchResult(item: ListedWorkItem): Record<string, unknown> {
  const owner = item.project
    ? { project_id: Number(extractSimpleId(item.project.id)) }
    : item.namespace && { group_id: Number(extractSimpleId(item.namespace.id)) };
  return {
    ...owner,
    ...(item.reference && { references: { full: item.reference } }),
    id: Number(extractSimpleId(item.id)),
    iid: Number(item.iid),
    title: item.title,
    description: item.description ?? null,
    state: item.state === 'OPEN' ? 'opened' : 'closed',
    confidential: item.confidential,
    type: item.workItemType?.name.toUpperCase().replace(/ /g, '_'),
    created_at: item.createdAt,
    updated_at: item.updatedAt,
    closed_at: item.closedAt ?? null,
    web_url: item.webUrl,
  };
}

/**
 * A work_items search of a project or group before GitLab 18.11, which has no such
 * search scope: the matching work items of every type from GitLab's work item listing,
 * which searches title and description as the scope does. An offset page is reached by
 * walking the listing's cursors. Confidentiality the listing cannot filter is checked on
 * the listed items within a bounded read; other filters it lacks are refused rather than
 * dropped.
 */
export async function searchWorkItemsByListing(input: ListingSearchInput): Promise<unknown> {
  const owner: Owner = input.action === 'project' ? 'project' : 'group';
  const typeName = owner === 'project' ? 'Project' : 'Group';
  const ownerId = input.action === 'project' ? input.project_id : input.group_id;
  const idField = input.action === 'project' ? { project_id: ownerId } : { group_id: ownerId };

  if (!graphqlSupports(typeName, 'workItems', 'search')) {
    refuse(
      input,
      `This GitLab instance can neither search work items (GitLab ${WORK_ITEMS_MIN_VERSION}+) nor list them by text for a ${owner}.`,
      'scope',
    );
  }
  if (owner === 'group' && !graphqlSupports('Group', 'workItems', 'includeDescendants')) {
    refuse(
      input,
      `This GitLab instance can neither search work items (GitLab ${WORK_ITEMS_MIN_VERSION}+) nor list a group's work items with its subgroups and projects.`,
      'scope',
    );
  }
  // A listing without the confidentiality filter (16.0) still lists each item's
  // confidentiality, so the filter is applied to the listed items instead.
  const localConfidential =
    input.confidential !== undefined && !graphqlSupports(typeName, 'workItems', 'confidential')
      ? input.confidential
      : undefined;
  const types = input.work_item_types?.map((type) => type.toUpperCase());
  const unknownTypes = types?.filter((type) => !graphqlSupports('IssueType', type));
  if (unknownTypes && unknownTypes.length > 0) {
    refuse(
      input,
      `This GitLab instance has no work item type ${unknownTypes.join(', ')}.`,
      'work_item_types',
    );
  }
  const local = localConfidential !== undefined;
  const nativeConfidential = local ? undefined : input.confidential;
  const client = ConnectionManager.getInstance().getClient(getGitLabApiUrlFromContext());
  const document = listingDocument(owner, nativeConfidential !== undefined);
  // Search orders by creation time, newest first, unless asked otherwise.
  const sort = `${input.order_by === 'updated_at' ? 'UPDATED' : 'CREATED'}_${input.sort === 'asc' ? 'ASC' : 'DESC'}`;
  const variables: ListingVariables = {
    fullPath: await fullPathOf(owner, ownerId),
    search: input.search,
    types,
    state: listingState(input.state),
    sort,
    confidential: nativeConfidential,
    // A locally filtered listing is read in GitLab's largest pages.
    first: local ? LOCAL_SCAN_PAGE_SIZE : input.per_page,
  };

  // Filtered locally, the requested offset page counts matching items only.
  const skip = ((input.page ?? 1) - 1) * input.per_page;
  const results: Array<Record<string, unknown>> = [];
  const respond = (partial: boolean) => ({
    ...idField,
    scope: 'work_items',
    count: results.length,
    results,
    ...(partial && {
      partial: true,
      message: `This GitLab instance cannot filter work items by confidentiality, so ${LOCAL_SCAN_PAGES * LOCAL_SCAN_PAGE_SIZE} listed work items were checked without completing the page.`,
    }),
  });
  let matched = 0;
  let after: string | undefined;
  for (let read = 1; ; read++) {
    const found = (await client.request(document, { ...variables, after }))[owner];
    if (!found) {
      throw new StructuredToolError({
        error_code: 'NOT_FOUND',
        tool: 'browse_search',
        action: input.action,
        http_status: 404,
        message: `${owner === 'project' ? 'Project' : 'Group'} '${ownerId}' was not found or is not accessible.`,
        resource_type: owner,
        resource_id: String(ownerId),
      });
    }
    // GitLab returns no listing when work items are not enabled for the group.
    if (!found.workItems) {
      refuse(
        input,
        `This GitLab instance has no work_items search scope (GitLab ${WORK_ITEMS_MIN_VERSION}+), and it does not list the work items of group '${ownerId}'.`,
        'scope',
      );
    }
    const { nodes, pageInfo } = found.workItems;
    // Unfiltered, the requested page is GitLab's page at that position.
    if (!local) {
      if (read >= (input.page ?? 1)) results.push(...nodes.map(toSearchResult));
      if (read >= (input.page ?? 1) || !pageInfo.hasNextPage || !pageInfo.endCursor) {
        return respond(false);
      }
      after = pageInfo.endCursor;
      continue;
    }
    for (const item of nodes) {
      if (item.confidential !== localConfidential) continue;
      if (matched++ >= skip) results.push(toSearchResult(item));
      if (results.length === input.per_page) return respond(false);
    }
    if (!pageInfo.hasNextPage || !pageInfo.endCursor) return respond(false);
    // A bounded read can end short of a full page without reaching the end of the
    // listing: callers that compose search pages read `partial`, not the row count.
    if (read >= LOCAL_SCAN_PAGES) return respond(true);
    after = pageInfo.endCursor;
  }
}
