import { GraphQLResponseError, type GraphQLClient } from '../../graphql/client';
import { extractSimpleId } from '../../utils/idConversion';
import { GitLabApiError, gitlab, paths } from '../../utils/gitlab-api';
import { graphqlConfirms, graphqlSupports } from '../instance-version';
import { fetchWorkItem, lookupQueries } from './lookup';
import type { BrowseWorkItemsInput } from './schema-readonly';

type Input = Extract<BrowseWorkItemsInput, { action: 'list_related_merge_requests' }>;

/** One related merge request, the same whichever API listed it. */
export interface RelatedMergeRequest {
  id: string;
  iid: string;
  title: string;
  state: string;
  draft: boolean;
  reference: string | null;
  webUrl: string;
  createdAt: string;
  mergedAt: string | null;
  author: string | null;
}

interface GraphQLMergeRequest {
  id: string;
  iid: string;
  title: string;
  state: string;
  draft: boolean;
  reference: string;
  webUrl: string;
  createdAt: string;
  mergedAt: string | null;
  author: { username: string } | null;
}

interface RestMergeRequest {
  id: number;
  iid: number;
  title: string;
  state: string;
  draft?: boolean;
  references?: { full?: string };
  web_url: string;
  created_at: string;
  merged_at: string | null;
  author: { username: string } | null;
}

interface Item {
  id: string;
  iid: string;
  project: { fullPath: string } | null;
  widgets?: Array<{
    type: string;
    relatedMergeRequests?: {
      nodes: GraphQLMergeRequest[];
      pageInfo: { hasNextPage: boolean; endCursor: string | null };
    } | null;
  }>;
}

interface PageVariables {
  [name: string]: unknown;
  first: number;
  after?: string;
}

const BASE = lookupQueries<Item, Record<string, never>>(
  'WorkItemProject',
  'id iid project { fullPath }',
);

// WorkItemWidgetDevelopment.relatedMergeRequests arrived in GitLab 17.6; an unknown field
// fails the whole query, so this selection is sent only where the schema may have it.
const WITH_RELATED = lookupQueries<Item, PageVariables>(
  'WorkItemRelatedMergeRequests',
  `id iid project { fullPath }
  widgets {
    type
    ... on WorkItemWidgetDevelopment {
      relatedMergeRequests(first: $first, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes {
          id iid title state draft webUrl createdAt mergedAt
          reference(full: true)
          author { username }
        }
      }
    }
  }`,
  ', $first: Int!, $after: String',
);

/** REST pages travel in the same `after` field as GraphQL cursors, told apart by this prefix. */
const PAGE_CURSOR = /^page:([1-9]\d*)$/;

const NOT_FOUND = 'Work item not found or not accessible';

function fromGraphQL(mr: GraphQLMergeRequest): RelatedMergeRequest {
  return {
    id: extractSimpleId(mr.id),
    iid: mr.iid,
    title: mr.title,
    state: mr.state,
    draft: mr.draft,
    reference: mr.reference,
    webUrl: mr.webUrl,
    createdAt: mr.createdAt,
    mergedAt: mr.mergedAt,
    author: mr.author?.username ?? null,
  };
}

function fromRest(mr: RestMergeRequest): RelatedMergeRequest {
  return {
    id: String(mr.id),
    iid: String(mr.iid),
    title: mr.title,
    state: mr.state,
    draft: mr.draft ?? false,
    reference: mr.references?.full ?? null,
    webUrl: mr.web_url,
    createdAt: mr.created_at,
    mergedAt: mr.merged_at,
    author: mr.author?.username ?? null,
  };
}

type ProjectItem = Item & { project: { fullPath: string } };

/** A visible work item of a project; GitLab relates merge requests to project items only. */
function projectItem(item: Item | null): ProjectItem {
  if (!item) throw new Error(NOT_FOUND);
  const { project } = item;
  if (!project)
    throw new Error(
      'GitLab relates merge requests only to work items of a project; this one belongs to a group',
    );
  return { ...item, project };
}

/** Whether GitLab rejected the query for naming a field or type its schema lacks. */
function rejectsRelatedField(error: unknown): boolean {
  return (
    error instanceof GraphQLResponseError &&
    error.data == null &&
    error.messages.some((message) => /relatedMergeRequests|WorkItemWidgetDevelopment/.test(message))
  );
}

/** One page through REST, which lists the same merge requests from GitLab 16.0, ordered by IID. */
async function restPage(projectPath: string, iid: string, first: number, page: number) {
  try {
    const result = await gitlab.getPage<RestMergeRequest>(
      `${paths.project(projectPath)}/issues/${iid}/related_merge_requests`,
      { query: { page, per_page: first } },
    );
    return {
      mergeRequests: result.items.map(fromRest),
      hasMore: result.nextPage !== null,
      endCursor: result.nextPage === null ? null : `page:${result.nextPage}`,
    };
  } catch (error) {
    if (error instanceof GitLabApiError && error.status === 404)
      throw new Error(NOT_FOUND, { cause: error });
    throw error;
  }
}

async function restListing(client: GraphQLClient, input: Input, page: number) {
  const item = projectItem(await fetchWorkItem(client, BASE, input, {}));
  return restPage(item.project.fullPath, item.iid, input.first, page);
}

/**
 * A bounded page of the merge requests GitLab relates to a work item: those that mention it
 * and those linked to it, as GitLab filters them for the current user. Read through the
 * work item's development widget where the instance has it, and through the REST issue
 * endpoint otherwise.
 */
export async function listRelatedMergeRequests(client: GraphQLClient, input: Input) {
  const pageCursor = input.after === undefined ? undefined : PAGE_CURSOR.exec(input.after);
  if (pageCursor) return restListing(client, input, Number(pageCursor[1]));

  if (graphqlSupports('WorkItemWidgetDevelopment', 'relatedMergeRequests')) {
    let read: Item | null;
    try {
      read = await fetchWorkItem(client, WITH_RELATED, input, {
        first: input.first,
        after: input.after,
      });
    } catch (error) {
      // Only an unconfirmed schema may lack the field; a confirmed one failed for another reason.
      if (graphqlConfirms('WorkItemWidgetDevelopment', 'relatedMergeRequests')) throw error;
      if (!rejectsRelatedField(error)) throw error;
      return fallback(client, input);
    }
    const item = projectItem(read);
    const widget = item.widgets?.find((entry) => entry.type === 'DEVELOPMENT');
    // A type without the development widget is still an issue record REST can answer for.
    if (!widget) return fallback(client, input, item);
    const connection = widget.relatedMergeRequests;
    if (!connection) throw new Error('GitLab did not return the related merge requests');
    return {
      mergeRequests: connection.nodes.map(fromGraphQL),
      hasMore: connection.pageInfo.hasNextPage,
      endCursor: connection.pageInfo.hasNextPage ? connection.pageInfo.endCursor : null,
    };
  }
  return fallback(client, input);
}

/** Continue through REST; a GraphQL cursor has no meaning there. */
async function fallback(client: GraphQLClient, input: Input, item?: ProjectItem) {
  if (input.after !== undefined)
    throw new Error('The cursor belongs to a different listing; start again without after');
  if (item) return restPage(item.project.fullPath, item.iid, input.first, 1);
  return restListing(client, input, 1);
}
