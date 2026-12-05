import type { GraphQLClient } from '../../graphql/client';
import { extractSimpleId } from '../../utils/idConversion';
import { graphqlSupports } from '../instance-version';
import { fetchWorkItem, lookupQueries } from './lookup';
import type { BrowseWorkItemsInput } from './schema-readonly';

type Input = Extract<BrowseWorkItemsInput, { action: 'list_discussions' }>;

interface Connection<T> {
  nodes: T[];
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
}

interface Note {
  id: string;
  body: string;
  system: boolean;
  internal: boolean | null;
  createdAt: string;
  author: { username: string };
}

interface Discussion {
  id: string;
  notes: Connection<Note>;
}

interface Item {
  id: string;
  widgets: Array<{ type: string; discussions?: Connection<Discussion> | null }>;
}

interface PageVariables {
  [name: string]: unknown;
  first: number;
  after?: string;
  notesFirst: number;
  notesAfter?: string;
}

// GitLab 16.0 exposes discussions with ALL_NOTES, including synthetic activity.
const PAGE_VARIABLES = ', $first: Int!, $after: String, $notesFirst: Int!, $notesAfter: String';
const FIELDS = `
  id
  widgets {
    type
    ... on WorkItemWidgetNotes {
      discussions(first: $first, after: $after, filter: ALL_NOTES) {
        pageInfo { hasNextPage endCursor }
        nodes {
          id
          notes(first: $notesFirst, after: $notesAfter) {
            pageInfo { hasNextPage endCursor }
            nodes { id body system internal createdAt author { username } }
          }
        }
      }
    }
  }
`;

const QUERIES = lookupQueries<Item, PageVariables>('WorkItemDiscussions', FIELDS, PAGE_VARIABLES);
const RESPONSE_BYTES = 4 * 1024 * 1024;

/** Query only the discussion projection using the instance's supported lookup. */
function readItem(client: GraphQLClient, input: Input): Promise<Item | null> {
  const page = {
    first: input.first,
    after: input.after,
    notesFirst: input.notes_first,
    notesAfter: input.notes_after,
  };
  return fetchWorkItem(client, QUERIES, input, page, RESPONSE_BYTES);
}

/** Return a bounded page and verify thread identity when resuming its notes. */
export async function listWorkItemDiscussions(client: GraphQLClient, input: Input) {
  if (!graphqlSupports('WorkItemWidgetNotes', 'discussions')) {
    throw new Error('This GitLab instance does not expose work item discussions');
  }
  const item = await readItem(client, input);
  if (!item) throw new Error('Work item not found or not accessible');
  const widget = item.widgets.find((entry) => entry.type === 'NOTES');
  if (!widget) throw new Error('This work item does not have a notes widget');
  const page = widget.discussions;
  if (!page) throw new Error('GitLab did not return discussions for this work item');
  if (input.discussion_id !== undefined && page.nodes[0]?.id !== input.discussion_id) {
    throw new Error(
      'The discussion page changed; find the discussion again before continuing its notes',
    );
  }
  return {
    workItemId: extractSimpleId(item.id),
    discussions: page.nodes,
    hasMore: page.pageInfo.hasNextPage,
    endCursor: page.pageInfo.endCursor,
  };
}
