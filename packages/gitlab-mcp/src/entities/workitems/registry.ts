import * as z from 'zod';
import { BrowseWorkItemsSchema } from './schema-readonly';
import { ManageWorkItemSchema } from './schema';
import { reorderWorkItem } from './reorder';
import { listWorkItemDiscussions } from './discussions';
import { DESCRIPTION_RACE_NOTE, planDescriptionEdits } from './description-edits';
import { listRelatedMergeRequests } from './related-mrs';
import { commentOnWorkItem, replyOnWorkItem, resolveWorkItemThread } from './notes';
import { getSavedView, listSavedViews } from './saved-views';
import {
  isLocalListFilter,
  localListMatcher,
  scanWorkItems,
  type ListConnection,
  type LocalListFilter,
  type ScanResult,
} from './list-scan';
import { ToolRegistry, EnhancedToolDefinition } from '../../types';
import { ConnectionManager } from '../../services/ConnectionManager';
import { assertActionAllowed } from '../utils';
import { getWorkItemTypes } from '../../utils/workItemTypes';
import {
  cleanWorkItemResponse,
  extractSimpleId,
  toGid,
  toGids,
  type GitLabWorkItem,
} from '../../utils/idConversion';
import { WidgetAvailability } from '../../services/WidgetAvailability';
import { graphqlSupports } from '../instance-version';
import type { GraphQLClient } from '../../graphql/client';
import { getGitLabApiUrlFromContext } from '../../oauth/token-context';
import {
  createVersionRestrictedError,
  normalizeTier,
  StructuredToolError,
} from '../../utils/error-handler';

// Define interface for work item type objects
interface WorkItemType {
  id: string;
  name: string;
}

/** Create-input widgets whose update-input shape is identical, so they can be deferred as-is. */
const SAME_SHAPE_CREATE_WIDGETS = [
  'assigneesWidget',
  'milestoneWidget',
  'startAndDueDateWidget',
  'hierarchyWidget',
  'weightWidget',
  'iterationWidget',
  'healthStatusWidget',
  'progressWidget',
  'colorWidget',
] as const;

type UpdateWidgetKey = Extract<keyof WorkItemUpdateInput, `${string}Widget`>;

/** Tool parameter each update widget carries, named in reports; exhaustive by type. */
const WIDGET_PROPERTY: Readonly<Record<UpdateWidgetKey, string>> = {
  timeTrackingWidget: 'timeEstimate',
  descriptionWidget: 'description',
  labelsWidget: 'labelIds',
  assigneesWidget: 'assigneeIds',
  milestoneWidget: 'milestoneId',
  startAndDueDateWidget: 'dates',
  hierarchyWidget: 'hierarchy',
  weightWidget: 'weight',
  iterationWidget: 'iterationId',
  healthStatusWidget: 'healthStatus',
  progressWidget: 'progressCurrentValue',
  colorWidget: 'color',
  verificationStatusWidget: 'verificationStatus',
};

/** A single-field widget input reports its value; a multi-field one reports the object. */
const unwrapWidget = (value: object): unknown =>
  Object.keys(value).length === 1 ? Object.values(value)[0] : value;

/** Whether this instance's workItemCreate input accepts the field. */
const createSupports = (field: string): boolean => graphqlSupports('WorkItemCreateInput', field);

/**
 * Refuse widgets this instance's update input lacks: they cannot be emulated,
 * and sending one makes GitLab reject the whole mutation, supported widgets
 * included. Names the tool parameters instead.
 */
function assertUpdatableWidgets(input: object, verb: 'set' | 'update'): void {
  const unsupported = (Object.keys(input) as Array<keyof WorkItemUpdateInput>)
    .filter((key): key is UpdateWidgetKey => key.endsWith('Widget'))
    .filter((key) => !graphqlSupports('WorkItemUpdateInput', key));
  if (unsupported.length > 0) {
    throw new Error(
      `This GitLab instance cannot ${verb} ${unsupported
        .map((key) => WIDGET_PROPERTY[key])
        .join(', ')} on work items`,
    );
  }
}

/** Tool parameter behind each server-side list filter, named in refusals. */
const LIST_FILTER_PARAMETER: Readonly<Record<WorkItemListFilter, string>> = {
  search: 'search',
  authorUsername: 'author_username',
  assigneeUsernames: 'assignee_usernames',
  labelName: 'label_names',
  milestoneTitle: 'milestone_titles',
  parentIds: 'parent_ids',
  sort: 'sort',
};

type ListVars = {
  namespacePath: string;
  types?: string[];
  state?: 'opened' | 'closed';
  first: number;
  after?: string;
};

/** GraphQL type whose `workItems` field each listing route queries. */
const LIST_OWNER_TYPE = {
  namespace: 'Namespace',
  project: 'Project',
  group: 'Group',
} as const;

/** A listing page, and the requested assignees GitLab could not resolve, if checked. */
type ListRead = (ScanResult | ListConnection) & { unresolvedAssignees?: string[] };

/**
 * Requested assignees GitLab cannot resolve. Its assignee filter drops such usernames
 * and requires only the rest, so two or more names need this check to keep the "all of
 * them" meaning; a single unknown name already matches nothing, and a single value may
 * be a group handle that GitLab expands to its members.
 */
async function findUnresolvedUsernames(
  client: GraphQLClient,
  usernames: readonly string[],
): Promise<string[]> {
  if (usernames.length < 2) return [];
  const data = await client.request(FIND_USERS_BY_USERNAME, {
    usernames: [...usernames],
    first: usernames.length,
  });
  const known = new Set(data.users?.nodes.map((u) => u.username.toLowerCase()));
  return usernames.filter((name) => !known.has(name.toLowerCase()));
}

/**
 * Read one listing route. Filters its `workItems` field accepts go into the query, so
 * GitLab applies them before paginating; assignee, label, milestone and parent filters
 * it lacks are applied to the listed widgets while reading upstream pages in order.
 * A missing filter that cannot be evaluated locally is refused: dropping it would
 * return the items it was meant to exclude. Null when the owner does not exist.
 */
async function readListRoute(
  client: GraphQLClient,
  owner: 'namespace' | 'project' | 'group',
  vars: ListVars,
  filterValues: WorkItemListFilterValues,
  filters: readonly WorkItemListFilter[],
  unresolvedAssignees: () => Promise<string[]>,
): Promise<ListRead | null> {
  const typeName = LIST_OWNER_TYPE[owner];
  const native = filters.filter((name) => graphqlSupports(typeName, 'workItems', name));
  const missing = filters.filter((name) => !native.includes(name));
  const refused = missing.filter((name) => !isLocalListFilter(name));
  if (refused.length > 0) {
    throw new Error(
      `This GitLab instance cannot filter ${owner === 'group' ? 'group ' : ''}work items by ${refused
        .map((name) => LIST_FILTER_PARAMETER[name])
        .join(', ')}`,
    );
  }
  const local: Pick<WorkItemListFilterValues, LocalListFilter> = Object.fromEntries(
    missing.filter(isLocalListFilter).map((name) => [name, filterValues[name]]),
  );
  // GitLab narrows by the usernames it resolves; when one is unknown the full condition
  // is checked on the listed assignees, where an existing user hidden from the lookup
  // (a banned one, for a non-admin) still counts.
  const unresolved = native.includes('assigneeUsernames') ? await unresolvedAssignees() : [];
  if (unresolved.length > 0) local.assigneeUsernames = filterValues.assigneeUsernames;
  const scan = Object.keys(local).length > 0;
  const query = workItemListQuery(owner, native, { itemCursors: scan });
  const fetchPage = async (first: number, after?: string): Promise<ListConnection | null> => {
    const data: Record<string, { workItems?: ListConnection | null } | null> = await client.request(
      query,
      { ...vars, ...filterValues, first, after },
    );
    const found = data[owner];
    return found ? (found.workItems ?? { nodes: [], pageInfo: { hasNextPage: false } }) : null;
  };
  const result = scan
    ? await scanWorkItems(fetchPage, localListMatcher(local), vars.first, vars.after)
    : await fetchPage(vars.first, vars.after);
  return result && unresolved.length > 0 ? { ...result, unresolvedAssignees: unresolved } : result;
}

/**
 * List a namespace's work items: the namespace-level query when the instance has
 * it, otherwise the project listing, then the group one.
 */
async function listWorkItems(
  client: GraphQLClient,
  vars: ListVars,
  filterValues: WorkItemListFilterValues,
): Promise<ListRead | null> {
  const filters = (Object.keys(LIST_FILTER_PARAMETER) as WorkItemListFilter[]).filter(
    (name) => filterValues[name] !== undefined,
  );
  // Looked up once, by the first route that sends the assignee filter to GitLab.
  let lookup: Promise<string[]> | undefined;
  const unresolved = () =>
    (lookup ??= findUnresolvedUsernames(client, filterValues.assigneeUsernames ?? []));
  const read = (owner: 'namespace' | 'project' | 'group') =>
    readListRoute(client, owner, vars, filterValues, filters, unresolved);
  if (graphqlSupports('Namespace', 'workItems')) return read('namespace');
  const project = await read('project');
  if (project) return project;
  if (!graphqlSupports('Group', 'workItems')) {
    throw new Error(
      `"${vars.namespacePath}" is not a project, and this GitLab instance cannot list group-level work items`,
    );
  }
  return read('group');
}

/** A namespace's work item types with the widgets each supports, when the instance says. */
async function listWorkItemTypes(namespace: string) {
  const types = await getWorkItemTypes(namespace, { withWidgets: true });
  if (types === null) {
    throw new Error(`Namespace "${namespace}" was not found or is not accessible`);
  }
  return {
    namespace,
    types: types.map(({ id, name, widgetDefinitions }) => ({
      id: extractSimpleId(id),
      name,
      ...(widgetDefinitions && { widgets: widgetDefinitions.map(({ type }) => type) }),
    })),
  };
}

/** Find a work item by namespace path + IID, falling back like listWorkItems. */
async function getWorkItemByIid(
  client: GraphQLClient,
  namespacePath: string,
  iid: string,
): Promise<GraphQLWorkItem | null> {
  const vars = { namespacePath, iid };
  if (graphqlSupports('Namespace', 'workItem')) {
    return (await client.request(GET_WORK_ITEM_BY_IID, vars)).namespace?.workItem ?? null;
  }
  const { project } = await client.request(GET_PROJECT_WORK_ITEM_BY_IID, vars);
  if (project) return project.workItems?.nodes[0] ?? null;
  if (!graphqlSupports('Group', 'workItems')) return null;
  const { group } = await client.request(GET_GROUP_WORK_ITEM_BY_IID, vars);
  return group?.workItems?.nodes[0] ?? null;
}

import {
  CREATE_WORK_ITEM_WITH_WIDGETS,
  FIND_USERS_BY_USERNAME,
  WorkItemCreateInput,
  workItemListQuery,
  type WorkItemListFilter,
  type WorkItemListFilterValues,
  GET_WORK_ITEM,
  GET_WORK_ITEM_BY_IID,
  GET_PROJECT_WORK_ITEM_BY_IID,
  GET_GROUP_WORK_ITEM_BY_IID,
  UPDATE_WORK_ITEM,
  DELETE_WORK_ITEM,
  TIMELOG_DELETE,
  WORK_ITEM_ADD_LINKED_ITEMS,
  WORK_ITEM_REMOVE_LINKED_ITEMS,
  WorkItemUpdateInput,
  WorkItem as GraphQLWorkItem,
} from '../../graphql/workItems';

// Types for work item structure - flexible widget interface for runtime processing
interface FlexibleWorkItemWidget {
  type: string;
  assignees?: {
    nodes?: Array<{
      id: string;
      username: string;
      name: string;
    }>;
  };
  labels?: {
    nodes?: Array<{
      id: string;
      title: string;
      color: string;
    }>;
  };
  milestone?: {
    id: string;
    title: string;
    state: string;
  };
  parent?: {
    id: string;
    iid: string;
    title: string;
    workItemType: string;
  };
  hasChildren?: boolean;
  timeEstimate?: number;
  totalTimeSpent?: number;
  verificationStatus?: string;
  testReports?: {
    nodes?: Array<{
      id: string;
      state: string;
      createdAt: string;
      author?: {
        id: string;
        username: string;
      };
    }>;
  };
}

interface SimplifiedWorkItem {
  id: string;
  iid: string;
  title: string;
  state: string;
  workItemType: string;
  webUrl: string;
  createdAt: string;
  updatedAt: string;
  description?: string;
  widgets?: Array<{
    type: string;
    assignees?: Array<{
      id: string;
      username: string;
      name: string;
    }>;
    labels?: Array<{
      id: string;
      title: string;
      color: string;
    }>;
    milestone?: {
      id: string;
      title: string;
      state: string;
    };
    parent?: {
      id: string;
      iid: string;
      title: string;
      workItemType: string;
    } | null;
    hasChildren?: boolean;
    timeEstimate?: number;
    totalTimeSpent?: number;
    verificationStatus?: string;
    testReports?: Array<{
      id: string;
      state: string;
      createdAt: string;
      author?: string;
    }>;
  }>;
}

// Function to simplify work item structure for agent consumption
const simplifyWorkItem = (
  workItem: GraphQLWorkItem,
  simple: boolean,
): GraphQLWorkItem | SimplifiedWorkItem => {
  if (!simple) return workItem;

  const simplified: SimplifiedWorkItem = {
    id: workItem.id,
    iid: workItem.iid,
    title: workItem.title,
    state: workItem.state,
    workItemType:
      typeof workItem.workItemType === 'string'
        ? workItem.workItemType
        : workItem.workItemType?.name || 'Unknown',
    webUrl: workItem.webUrl,
    createdAt: workItem.createdAt,
    updatedAt: workItem.updatedAt,
  };

  // Add description if it exists and is not too long
  if (workItem.description && typeof workItem.description === 'string') {
    simplified.description =
      workItem.description.length > 200
        ? workItem.description.substring(0, 200) + '...'
        : workItem.description;
  }

  // Extract essential widgets only
  if (workItem.widgets && Array.isArray(workItem.widgets)) {
    const essentialWidgets: SimplifiedWorkItem['widgets'] = [];

    for (const widget of workItem.widgets) {
      // Use type assertion to access widget properties dynamically
      const flexWidget = widget as unknown as FlexibleWorkItemWidget;

      switch (flexWidget.type) {
        case 'ASSIGNEES':
          if (flexWidget.assignees?.nodes && flexWidget.assignees.nodes.length > 0) {
            essentialWidgets.push({
              type: 'ASSIGNEES',
              assignees: flexWidget.assignees.nodes.map((assignee) => ({
                id: assignee.id,
                username: assignee.username,
                name: assignee.name,
              })),
            });
          }
          break;
        case 'LABELS':
          if (flexWidget.labels?.nodes && flexWidget.labels.nodes.length > 0) {
            essentialWidgets.push({
              type: 'LABELS',
              labels: flexWidget.labels.nodes.map((label) => ({
                id: label.id,
                title: label.title,
                color: label.color,
              })),
            });
          }
          break;
        case 'MILESTONE':
          if (flexWidget.milestone) {
            essentialWidgets.push({
              type: 'MILESTONE',
              milestone: {
                id: flexWidget.milestone.id,
                title: flexWidget.milestone.title,
                state: flexWidget.milestone.state,
              },
            });
          }
          break;
        case 'HIERARCHY':
          if (flexWidget.parent || flexWidget.hasChildren) {
            essentialWidgets.push({
              type: 'HIERARCHY',
              parent: flexWidget.parent
                ? {
                    id: flexWidget.parent.id,
                    iid: flexWidget.parent.iid,
                    title: flexWidget.parent.title,
                    workItemType: flexWidget.parent.workItemType,
                  }
                : null,
              hasChildren: flexWidget.hasChildren,
            });
          }
          break;
        case 'TIME_TRACKING':
          if (flexWidget.timeEstimate !== undefined || flexWidget.totalTimeSpent !== undefined) {
            essentialWidgets.push({
              type: 'TIME_TRACKING',
              timeEstimate: flexWidget.timeEstimate,
              totalTimeSpent: flexWidget.totalTimeSpent,
            });
          }
          break;
        case 'VERIFICATION_STATUS':
          if (flexWidget.verificationStatus) {
            essentialWidgets.push({
              type: 'VERIFICATION_STATUS',
              verificationStatus: flexWidget.verificationStatus,
            });
          }
          break;
        case 'TEST_REPORTS':
          if (flexWidget.testReports?.nodes && flexWidget.testReports.nodes.length > 0) {
            essentialWidgets.push({
              type: 'TEST_REPORTS',
              testReports: flexWidget.testReports.nodes.map((report) => ({
                id: report.id,
                state: report.state,
                createdAt: report.createdAt,
                author: report.author?.username,
              })),
            });
          }
          break;
      }
    }

    if (essentialWidgets && essentialWidgets.length > 0) {
      simplified.widgets = essentialWidgets;
    }
  }

  return simplified;
};

/**
 * Work items tools registry - 2 CQRS tools replacing 5 individual tools
 *
 * browse_work_items (Query): list, get, list_discussions, list_types, list_saved_views, get_saved_view
 * manage_work_item (Command): create, update, delete, delete_timelog, add_link, remove_link
 */
export const workitemsToolRegistry: ToolRegistry = new Map<string, EnhancedToolDefinition>([
  // ============================================================================
  // browse_work_items - CQRS Query Tool (discriminated union schema)
  // TypeScript automatically narrows types in each switch case
  // ============================================================================
  [
    'browse_work_items',
    {
      name: 'browse_work_items',
      projectableActions: ['list', 'list_discussions'],
      description:
        "Find and inspect issues, epics, tasks, and other work items. Actions: list (filter by type, state, text, author, assignees, labels, milestones or parent, applied before paging; sort), get (details by ID or namespace+iid), list_discussions (paginated comments, replies, and system notes), list_related_merge_requests (paginated merge requests that mention or are linked to a project work item), list_types (work item types of a namespace and the widgets each supports), list_saved_views (a namespace's saved views you can see), get_saved_view (a saved view's filters and sort with a page of its work items, flagged when not exact). Related: manage_work_item to create/update/delete.",
      inputSchema: z.toJSONSchema(BrowseWorkItemsSchema),
      // Queries adapt to the instance schema (unknown widget fragments dropped,
      // project/group fallbacks for the namespace-level queries). Every list filter
      // works from 16.0: assignee, label, milestone and parent filters missing from
      // an older workItems field are applied to the listed widgets instead. Saved
      // views exist from 18.9: 18.7 and 18.8 declare the field but always return none.
      requirements: {
        default: { tier: 'free' },
        actions: {
          list_saved_views: { tier: 'free', minVersion: '18.9' },
          get_saved_view: { tier: 'free', minVersion: '18.9' },
        },
      },
      gate: { envVar: 'USE_WORKITEMS', defaultValue: true },
      handler: async (args: unknown): Promise<unknown> => {
        const input = BrowseWorkItemsSchema.parse(args);

        assertActionAllowed('browse_work_items', input.action);

        switch (input.action) {
          case 'list': {
            const { namespace, types, state, first, after, simple } = input;
            const namespacePath = namespace;
            // GitLab compares the count of matched label titles with the count given, so a
            // repeated value would match nothing; repeats never change the meaning.
            const unique = (values?: string[]) => values && [...new Set(values)];
            const filterValues: WorkItemListFilterValues = {
              search: input.search,
              authorUsername: input.author_username,
              assigneeUsernames: unique(input.assignee_usernames),
              labelName: unique(input.label_names),
              milestoneTitle: unique(input.milestone_titles),
              parentIds: unique(input.parent_ids && toGids(input.parent_ids, 'WorkItem')),
              sort: input.sort,
            };

            // Get GraphQL client from ConnectionManager
            const connectionManager = ConnectionManager.getInstance();
            const client = connectionManager.getClient(getGitLabApiUrlFromContext());

            // No state requested matches nothing.
            if (state.length === 0) return { items: [], hasMore: false, endCursor: null };

            // GitLab filters by state (IssuableState) before paginating, so each
            // page and its hasNextPage describe the requested states only. Both
            // states need no filter.
            const wantsOpen = state.includes('OPEN');
            const wantsClosed = state.includes('CLOSED');
            let serverState: 'opened' | 'closed' | undefined;
            if (wantsOpen !== wantsClosed) serverState = wantsOpen ? 'opened' : 'closed';

            // For the work items GraphQL query, use type names as-is (GraphQL expects enum values)
            const listVars = {
              namespacePath,
              types,
              state: serverState,
              first: first || 20,
              after,
            };
            const workItemsData = await listWorkItems(client, listVars, filterValues);
            const pageInfo = {
              hasNextPage: workItemsData?.pageInfo?.hasNextPage ?? false,
              endCursor: workItemsData?.pageInfo?.endCursor ?? null,
            };

            // Apply simplification if requested and clean GIDs
            const finalResults = (workItemsData?.nodes ?? []).map((item: GraphQLWorkItem) => {
              const cleanedItem = cleanWorkItemResponse(item as unknown as GitLabWorkItem);
              return simplifyWorkItem(cleanedItem as GraphQLWorkItem, simple);
            });

            // A locally filtered page stops after a bounded read; say so when it is short
            // with more to read, so a short page is not taken for the end. Name the items
            // it could not decide, so their absence is not taken for a miss.
            const notes: string[] = [];
            if (workItemsData?.unresolvedAssignees) {
              notes.push(
                `GitLab found no user named ${workItemsData.unresolvedAssignees.join(', ')} and ignores such usernames, so each work item was checked to be assigned to every requested user.`,
              );
            }
            if (workItemsData && 'scanned' in workItemsData) {
              if (pageInfo.hasNextPage && finalResults.length < listVars.first) {
                notes.push(
                  `This GitLab instance cannot apply every filter before paging, so ${workItemsData.scanned} work items were checked without filling the page; pass endCursor to continue.`,
                );
              }
              if (workItemsData.unverified > 0) {
                notes.push(
                  `${workItemsData.unverified} work items could not be checked because GitLab did not list all of their labels, assignees, milestone or parent, so they are not listed.`,
                );
              }
            }
            return {
              items: finalResults,
              hasMore: pageInfo.hasNextPage ?? false,
              endCursor: pageInfo.endCursor ?? null,
              ...(notes.length > 0 && { note: notes.join(' ') }),
            };
          }

          case 'list_discussions': {
            const client = ConnectionManager.getInstance().getClient(getGitLabApiUrlFromContext());
            return listWorkItemDiscussions(client, input);
          }

          case 'list_related_merge_requests': {
            const client = ConnectionManager.getInstance().getClient(getGitLabApiUrlFromContext());
            return listRelatedMergeRequests(client, input);
          }

          case 'list_types':
            return listWorkItemTypes(input.namespace);

          case 'list_saved_views': {
            const client = ConnectionManager.getInstance().getClient(getGitLabApiUrlFromContext());
            return listSavedViews(client, input);
          }

          case 'get_saved_view': {
            const client = ConnectionManager.getInstance().getClient(getGitLabApiUrlFromContext());
            const read = await getSavedView(client, input);
            return {
              ...read,
              items: read.items.map((item) =>
                simplifyWorkItem(
                  cleanWorkItemResponse(item as unknown as GitLabWorkItem) as GraphQLWorkItem,
                  input.simple,
                ),
              ),
            };
          }

          case 'get': {
            // TypeScript knows: input has either (namespace + iid) or (id)
            const { namespace, iid, id } = input;

            // Get GraphQL client from ConnectionManager
            const connectionManager = ConnectionManager.getInstance();
            const client = connectionManager.getClient(getGitLabApiUrlFromContext());

            // Route to appropriate query based on input
            if (namespace !== undefined && iid !== undefined) {
              // Lookup by namespace + IID (preferred for URL-based requests)
              const workItem = await getWorkItemByIid(client, namespace, iid);
              if (!workItem) {
                throw new Error(
                  `Work item with IID "${iid}" not found in namespace "${namespace}"`,
                );
              }

              return cleanWorkItemResponse(workItem as unknown as GitLabWorkItem);
            } else if (id !== undefined) {
              // Lookup by global ID (backward compatible)
              // Convert simple ID to GID for API call
              const workItemGid = toGid(id, 'WorkItem');

              // Use GraphQL query for getting work item details
              const response = await client.request(GET_WORK_ITEM, { id: workItemGid });

              if (!response.workItem) {
                throw new Error(`Work item with ID "${id}" not found`);
              }

              return cleanWorkItemResponse(response.workItem as unknown as GitLabWorkItem);
            } else {
              // This should never happen due to schema validation
              throw new Error(
                "Either 'id' (global ID) or both 'namespace' and 'iid' (from URL) must be provided",
              );
            }
          }

          /* istanbul ignore next -- unreachable with Zod discriminatedUnion */
          default:
            throw new Error(`Unknown action: ${(input as { action: string }).action}`);
        }
      },
    },
  ],

  // ============================================================================
  // manage_work_item - CQRS Command Tool (discriminated union schema)
  // TypeScript automatically narrows types in each switch case
  // ============================================================================
  [
    'manage_work_item',
    {
      name: 'manage_work_item',
      description:
        'Create, update, delete, reorder, or link work items (issues, epics, tasks). Actions: create (epics need GROUP namespace, issues/tasks need PROJECT), update (widgets: dates, time tracking, weight, iterations, health, progress, hierarchy; the description as a whole or by exact-fragment edits with a dry_run preview), reorder (issue card before/after other global IDs; board discovered internally), delete (permanent), delete_timelog (remove a time tracking entry by its global ID), add_link/remove_link (BLOCKS/BLOCKED_BY/RELATED), comment (add a note, optionally internal), reply (answer a thread from browse_work_items list_discussions), resolve_thread (resolve or reopen a resolvable thread). Works for project items and group epics. Related: browse_work_items for discovery.',
      inputSchema: z.toJSONSchema(ManageWorkItemSchema),
      // create/update adapt to the instance schema (widgets its create input lacks
      // go through a follow-up update). The linked-items mutations have no older
      // equivalent: GitLab added them in 16.4.
      requirements: {
        default: { tier: 'free' },
        actions: {
          add_link: { tier: 'free', minVersion: '16.4' },
          remove_link: { tier: 'free', minVersion: '16.4' },
        },
        parameters: {
          weight: { tier: 'premium', notes: 'Work item weight widget' },
          iterationId: { tier: 'premium', notes: 'Iteration widget' },
          healthStatus: { tier: 'ultimate', notes: 'Health status widget' },
        },
      },
      gate: { envVar: 'USE_WORKITEMS', defaultValue: true },
      handler: async (args: unknown): Promise<unknown> => {
        const input = ManageWorkItemSchema.parse(args);

        assertActionAllowed('manage_work_item', input.action);

        switch (input.action) {
          case 'reorder':
            return reorderWorkItem(input);
          case 'comment':
            return commentOnWorkItem(
              ConnectionManager.getInstance().getClient(getGitLabApiUrlFromContext()),
              input,
            );
          case 'reply':
            return replyOnWorkItem(
              ConnectionManager.getInstance().getClient(getGitLabApiUrlFromContext()),
              input,
            );
          case 'resolve_thread':
            return resolveWorkItemThread(
              ConnectionManager.getInstance().getClient(getGitLabApiUrlFromContext()),
              input,
            );
          case 'create': {
            const {
              namespace,
              title,
              workItemType,
              description,
              assigneeIds,
              labelIds,
              milestoneId,
              startDate,
              dueDate,
              parentId,
              childrenIds,
              timeEstimate,
              isFixed,
              weight,
              iterationId,
              progressCurrentValue,
              healthStatus,
              color,
            } = input;
            const namespacePath = namespace;
            const workItemTitle = title;
            const workItemTypeName = workItemType;

            // Validate widget parameters against instance version/tier.
            const widgetParams: Record<string, unknown> = {
              description,
              milestoneId,
              startDate,
              dueDate,
              parentId,
              childrenIds,
              timeEstimate,
              isFixed,
              weight,
              iterationId,
              progressCurrentValue,
              healthStatus,
              color,
            };
            if (assigneeIds && assigneeIds.length > 0) {
              widgetParams.assigneeIds = assigneeIds;
            }
            if (labelIds && labelIds.length > 0) {
              widgetParams.labelIds = labelIds;
            }
            const validationFailure = WidgetAvailability.validateWidgetParams(
              widgetParams,
              getGitLabApiUrlFromContext(),
            );
            if (validationFailure) {
              throw new StructuredToolError(
                createVersionRestrictedError(
                  'manage_work_item',
                  'create',
                  validationFailure.widget,
                  validationFailure.parameter,
                  validationFailure.requiredVersion,
                  validationFailure.detectedVersion,
                  normalizeTier(validationFailure.requiredTier),
                  validationFailure.currentTier === null
                    ? undefined
                    : normalizeTier(validationFailure.currentTier),
                ),
              );
            }

            // Get GraphQL client from ConnectionManager
            const connectionManager = ConnectionManager.getInstance();
            const client = connectionManager.getClient(getGitLabApiUrlFromContext());

            // Convert simple type name to work item type GID
            const workItemTypes = await getWorkItemTypes(namespacePath);
            if (workItemTypes === null) {
              throw new Error(`Namespace "${namespacePath}" was not found or is not accessible`);
            }
            const workItemTypeObj = workItemTypes.find(
              (t: WorkItemType) =>
                t.name.toUpperCase().replace(/\s+/g, '_') ===
                workItemTypeName.toUpperCase().replace(/\s+/g, '_'),
            );

            if (!workItemTypeObj) {
              throw new Error(
                `Work item type "${workItemTypeName}" not found in namespace "${namespacePath}". Available types: ${workItemTypes.map((t) => t.name).join(', ')}`,
              );
            }

            // Build input with widgets support for GitLab 18.3 API
            const createInput: WorkItemCreateInput = {
              namespacePath,
              title: workItemTitle,
              workItemTypeId: workItemTypeObj.id,
            };

            // Add optional description
            if (description !== undefined) {
              createInput.description = description;
            }

            // Add widgets only if data is provided
            if (assigneeIds !== undefined && assigneeIds.length > 0) {
              createInput.assigneesWidget = { assigneeIds: toGids(assigneeIds, 'User') };
            }

            if (labelIds !== undefined && labelIds.length > 0) {
              createInput.labelsWidget = { labelIds: toGids(labelIds, 'Label') };
            }

            if (milestoneId !== undefined) {
              createInput.milestoneWidget = { milestoneId: toGid(milestoneId, 'Milestone') };
            }

            // Start and due date widget
            if (startDate !== undefined || dueDate !== undefined || isFixed !== undefined) {
              createInput.startAndDueDateWidget = {};
              if (startDate !== undefined) createInput.startAndDueDateWidget.startDate = startDate;
              if (dueDate !== undefined) createInput.startAndDueDateWidget.dueDate = dueDate;
              if (isFixed !== undefined) createInput.startAndDueDateWidget.isFixed = isFixed;
            }

            // Hierarchy widget
            if (parentId !== undefined || (childrenIds !== undefined && childrenIds.length > 0)) {
              createInput.hierarchyWidget = {};
              if (parentId !== undefined) {
                createInput.hierarchyWidget.parentId = toGid(parentId, 'WorkItem');
              }
              if (childrenIds !== undefined && childrenIds.length > 0) {
                createInput.hierarchyWidget.childrenIds = toGids(childrenIds, 'WorkItem');
              }
            }

            // NOTE: timeTrackingWidget is NOT supported on WorkItemCreateInput by GitLab API
            // Time estimate will be applied via a follow-up update call after creation
            // See: https://gitlab.com/gitlab-org/gitlab/-/merge_requests/143507

            // Weight widget (Premium)
            if (weight !== undefined) {
              createInput.weightWidget = { weight };
            }

            // Iteration widget (Premium)
            if (iterationId !== undefined) {
              createInput.iterationWidget = {
                iterationId: toGid(iterationId, 'Iteration'),
              };
            }

            // Health status widget (Ultimate)
            if (healthStatus !== undefined) {
              createInput.healthStatusWidget = { healthStatus };
            }

            // Progress widget (Premium, OKR)
            if (progressCurrentValue !== undefined) {
              createInput.progressWidget = { currentValue: progressCurrentValue };
            }

            // Color widget (Ultimate, epics)
            if (color !== undefined) {
              createInput.colorWidget = { color };
            }

            // Anything this instance's create input does not accept (older GitLab
            // takes only a few widgets on create; time tracking is never accepted)
            // is applied by one follow-up update, keeping create a single tool call.
            const deferred: Omit<WorkItemUpdateInput, 'id'> = {};
            if (createInput.description !== undefined && !createSupports('description')) {
              deferred.descriptionWidget = { description: createInput.description };
              delete createInput.description;
            }
            if (createInput.labelsWidget && !createSupports('labelsWidget')) {
              deferred.labelsWidget = { addLabelIds: createInput.labelsWidget.labelIds };
              delete createInput.labelsWidget;
            }
            for (const key of SAME_SHAPE_CREATE_WIDGETS) {
              if (createInput[key] !== undefined && !createSupports(key)) {
                Object.assign(deferred, { [key]: createInput[key] });
                delete createInput[key];
              }
            }
            if (timeEstimate !== undefined) {
              deferred.timeTrackingWidget = { timeEstimate };
            }
            // Checked before anything is created, so a refusal leaves no half-set item.
            assertUpdatableWidgets(deferred, 'set');

            // Use comprehensive mutation with widgets support
            const response = await client.request(CREATE_WORK_ITEM_WITH_WIDGETS, {
              input: createInput,
            });

            if (
              response.workItemCreate?.errors?.length &&
              response.workItemCreate.errors.length > 0
            ) {
              throw new Error(
                `GitLab GraphQL errors: ${response.workItemCreate.errors.join(', ')}`,
              );
            }

            if (!response.workItemCreate?.workItem) {
              throw new Error('Work item creation failed - no work item returned');
            }

            const createdWorkItem = response.workItemCreate.workItem;

            // Step 2: apply deferred widgets via update. A failure keeps the
            // created item and reports each property that could not be applied.
            if (Object.keys(deferred).length > 0) {
              const withWarning = (error: string) => ({
                ...cleanWorkItemResponse(createdWorkItem as unknown as GitLabWorkItem),
                _warning: {
                  message:
                    'Work item created successfully, but some properties could not be applied',
                  failedProperties: Object.fromEntries(
                    Object.entries(deferred).map(([widget, requestedValue]) => [
                      WIDGET_PROPERTY[widget as UpdateWidgetKey],
                      { requestedValue: unwrapWidget(requestedValue as object), error },
                    ]),
                  ),
                },
              });

              try {
                const updateResponse = await client.request(UPDATE_WORK_ITEM, {
                  input: { id: createdWorkItem.id, ...deferred },
                });

                if (updateResponse.workItemUpdate?.errors?.length) {
                  return withWarning(updateResponse.workItemUpdate.errors.join(', '));
                }
                if (updateResponse.workItemUpdate?.workItem) {
                  return cleanWorkItemResponse(
                    updateResponse.workItemUpdate.workItem as unknown as GitLabWorkItem,
                  );
                }
                return withWarning('Follow-up update returned no work item');
              } catch (updateError) {
                return withWarning(
                  updateError instanceof Error
                    ? updateError.message
                    : 'Unknown error applying deferred properties',
                );
              }
            }

            return cleanWorkItemResponse(createdWorkItem as unknown as GitLabWorkItem);
          }

          case 'update': {
            const {
              id,
              title,
              description,
              description_edits: descriptionEdits,
              dry_run: dryRun,
              state,
              assigneeIds,
              labelIds,
              addLabelIds,
              removeLabelIds,
              milestoneId,
              startDate,
              dueDate,
              parentId,
              childrenIds,
              timeEstimate,
              timeSpent,
              timeSpentAt,
              timeSpentSummary,
              isFixed,
              weight,
              iterationId,
              progressCurrentValue,
              healthStatus,
              color,
              verificationStatus,
              linkType,
              targetId,
            } = input;
            const workItemId = id;

            // Validate linked items params: both must be provided together
            if ((linkType !== undefined) !== (targetId !== undefined)) {
              throw new Error(
                'Both linkType and targetId must be provided together to create a linked item relationship',
              );
            }

            // Validate label params: labelIds cannot be used with addLabelIds/removeLabelIds
            if (
              labelIds !== undefined &&
              (addLabelIds !== undefined || removeLabelIds !== undefined)
            ) {
              throw new Error(
                'labelIds (replace all) cannot be used together with addLabelIds or removeLabelIds. ' +
                  'Use labelIds to set exact labels, or use addLabelIds/removeLabelIds for incremental changes.',
              );
            }

            // Validate widget parameters against instance version/tier.
            // For labels, any of labelIds/addLabelIds/removeLabelIds triggers LABELS widget validation
            const widgetParams: Record<string, unknown> = {
              description: description ?? descriptionEdits,
              assigneeIds,
              labelIds,
              addLabelIds,
              removeLabelIds,
              milestoneId,
              startDate,
              dueDate,
              parentId,
              childrenIds,
              timeEstimate,
              timeSpent,
              isFixed,
              weight,
              iterationId,
              progressCurrentValue,
              healthStatus,
              color,
              verificationStatus,
              linkType,
              targetId,
            };
            const validationFailure = WidgetAvailability.validateWidgetParams(
              widgetParams,
              getGitLabApiUrlFromContext(),
            );
            if (validationFailure) {
              throw new StructuredToolError(
                createVersionRestrictedError(
                  'manage_work_item',
                  'update',
                  validationFailure.widget,
                  validationFailure.parameter,
                  validationFailure.requiredVersion,
                  validationFailure.detectedVersion,
                  normalizeTier(validationFailure.requiredTier),
                  validationFailure.currentTier === null
                    ? undefined
                    : normalizeTier(validationFailure.currentTier),
                ),
              );
            }

            // Get GraphQL client from ConnectionManager
            const connectionManager = ConnectionManager.getInstance();
            const client = connectionManager.getClient(getGitLabApiUrlFromContext());

            // Convert simple ID to GID for API call
            const workItemGid = toGid(workItemId, 'WorkItem');

            // Build dynamic input object based on provided values
            const updateInput: WorkItemUpdateInput = { id: workItemGid };

            // Add basic properties if provided
            if (title !== undefined) updateInput.title = title;
            if (state !== undefined) updateInput.stateEvent = state;

            // Add widget objects only if data is provided
            if (description !== undefined) {
              updateInput.descriptionWidget = { description };
            }

            // Fragment edits are worked out against the description as it is now; a preview
            // stops here, before anything is written.
            const editPlan =
              descriptionEdits === undefined
                ? undefined
                : await planDescriptionEdits(client, workItemGid, descriptionEdits);
            if (editPlan && dryRun) {
              return {
                dry_run: true,
                id: extractSimpleId(workItemGid),
                diff: editPlan.diff,
                diff_truncated: editPlan.diff_truncated,
                description: editPlan.after,
                note: 'Nothing was saved. Applying the edits reads the description again and matches the fragments against what it holds then.',
              };
            }
            if (editPlan) updateInput.descriptionWidget = { description: editPlan.after };

            if (assigneeIds !== undefined) {
              updateInput.assigneesWidget = { assigneeIds: toGids(assigneeIds, 'User') };
            }

            // Labels widget: labelIds replaces all, addLabelIds/removeLabelIds are incremental
            // Note: labelIds and addLabelIds/removeLabelIds are mutually exclusive (validated above)
            // GitLab API does NOT support labelIds directly - only addLabelIds/removeLabelIds
            // For replace mode, we calculate diff to avoid conflicts
            if (labelIds !== undefined) {
              // Replace mode: calculate diff between current and desired state
              // First, fetch current labels from the work item
              const currentWorkItem = await client.request(GET_WORK_ITEM, { id: workItemGid });
              const currentLabels =
                (
                  (currentWorkItem.workItem?.widgets as Array<{
                    type: string;
                    labels?: { nodes?: Array<{ id: string }> };
                  }>) || []
                )
                  .find((w) => w.type === 'LABELS')
                  ?.labels?.nodes?.map((l) => l.id) ?? [];

              const newLabelGids = toGids(labelIds, 'Label');

              // Calculate diff: remove only labels NOT in new set, add only labels NOT in current set
              // This ensures no label appears in both removeLabelIds and addLabelIds
              const labelsToRemove = currentLabels.filter((id) => !newLabelGids.includes(id));
              const labelsToAdd = newLabelGids.filter((id) => !currentLabels.includes(id));

              // Build labelsWidget with calculated diff only if changes are needed
              if (labelsToRemove.length > 0 || labelsToAdd.length > 0) {
                updateInput.labelsWidget = {};
                if (labelsToRemove.length > 0) {
                  updateInput.labelsWidget.removeLabelIds = labelsToRemove;
                }
                if (labelsToAdd.length > 0) {
                  updateInput.labelsWidget.addLabelIds = labelsToAdd;
                }
              }
            } else if (addLabelIds !== undefined || removeLabelIds !== undefined) {
              // Incremental mode: add and/or remove labels
              updateInput.labelsWidget = {};
              if (addLabelIds !== undefined && addLabelIds.length > 0) {
                updateInput.labelsWidget.addLabelIds = toGids(addLabelIds, 'Label');
              }
              if (removeLabelIds !== undefined && removeLabelIds.length > 0) {
                updateInput.labelsWidget.removeLabelIds = toGids(removeLabelIds, 'Label');
              }
            }

            // VALIDATION: Ensure no label appears in both add and remove lists
            // This catches both user errors (incremental mode) and logic bugs (replace mode)
            if (updateInput.labelsWidget?.addLabelIds && updateInput.labelsWidget?.removeLabelIds) {
              const addSet = new Set(updateInput.labelsWidget.addLabelIds);
              const removeSet = new Set(updateInput.labelsWidget.removeLabelIds);
              const intersection = [...addSet].filter((id) => removeSet.has(id));

              if (intersection.length > 0) {
                throw new Error(
                  `Invalid label operation: cannot add and remove the same labels simultaneously: ${intersection.join(', ')}`,
                );
              }
            }

            if (milestoneId !== undefined) {
              updateInput.milestoneWidget = { milestoneId: toGid(milestoneId, 'Milestone') };
            }

            // Start and due date widget
            if (startDate !== undefined || dueDate !== undefined || isFixed !== undefined) {
              updateInput.startAndDueDateWidget = {};
              if (startDate !== undefined) updateInput.startAndDueDateWidget.startDate = startDate;
              if (dueDate !== undefined) updateInput.startAndDueDateWidget.dueDate = dueDate;
              if (isFixed !== undefined) updateInput.startAndDueDateWidget.isFixed = isFixed;
            }

            // Hierarchy widget
            if (parentId !== undefined || (childrenIds !== undefined && childrenIds.length > 0)) {
              updateInput.hierarchyWidget = {};
              if (parentId !== undefined) {
                // null means unlink parent, string means set parent
                updateInput.hierarchyWidget.parentId =
                  parentId === null ? null : toGid(parentId, 'WorkItem');
              }
              if (childrenIds !== undefined && childrenIds.length > 0) {
                updateInput.hierarchyWidget.childrenIds = toGids(childrenIds, 'WorkItem');
              }
            }

            // Validate timelog-related params require timeSpent
            if (
              (timeSpentAt !== undefined || timeSpentSummary !== undefined) &&
              timeSpent === undefined
            ) {
              throw new Error(
                'timeSpentAt and timeSpentSummary require timeSpent to be specified (they are timelog entry properties)',
              );
            }

            // Time tracking widget
            if (timeEstimate !== undefined || timeSpent !== undefined) {
              updateInput.timeTrackingWidget = {};
              if (timeEstimate !== undefined) {
                updateInput.timeTrackingWidget.timeEstimate = timeEstimate;
              }
              if (timeSpent !== undefined) {
                updateInput.timeTrackingWidget.timelog = {
                  timeSpent,
                  ...(timeSpentAt !== undefined && { spentAt: timeSpentAt }),
                  ...(timeSpentSummary !== undefined && { summary: timeSpentSummary }),
                };
              }
            }

            // Weight widget (Premium)
            if (weight !== undefined) {
              updateInput.weightWidget = { weight };
            }

            // Iteration widget (Premium)
            if (iterationId !== undefined) {
              updateInput.iterationWidget = {
                iterationId: iterationId === null ? null : toGid(iterationId, 'Iteration'),
              };
            }

            // Health status widget (Ultimate)
            if (healthStatus !== undefined) {
              updateInput.healthStatusWidget = { healthStatus };
            }

            // Progress widget (Premium, OKR)
            if (progressCurrentValue !== undefined) {
              updateInput.progressWidget = { currentValue: progressCurrentValue };
            }

            // Color widget (Ultimate, epics)
            if (color !== undefined) {
              updateInput.colorWidget = { color };
            }

            // Verification status widget (Ultimate, requirements)
            if (verificationStatus !== undefined) {
              updateInput.verificationStatusWidget = { verificationStatus };
            }

            assertUpdatableWidgets(updateInput, 'update');

            // Use single GraphQL mutation with dynamic input
            const response = await client.request(UPDATE_WORK_ITEM, { input: updateInput });

            if (
              response.workItemUpdate?.errors?.length &&
              response.workItemUpdate.errors.length > 0
            ) {
              throw new Error(
                `GitLab GraphQL errors: ${response.workItemUpdate.errors.join(', ')}`,
              );
            }

            if (!response.workItemUpdate?.workItem) {
              throw new Error('Work item update failed - no work item returned');
            }

            const updatedWorkItem = response.workItemUpdate.workItem;

            // A saved description that differs from the edited one means a concurrent change
            // reached GitLab; it is reported, never repaired by writing again.
            let editNotice: Record<string, string> = {};
            if (editPlan) {
              editNotice = { note: DESCRIPTION_RACE_NOTE };
              // UPDATE_WORK_ITEM selects the description at the top level, not in the widget.
              if ((updatedWorkItem.description ?? '') !== editPlan.after)
                editNotice.descriptionWarning =
                  'GitLab saved a description that differs from the edited one, so another change reached it at the same time; read the work item and check its description.';
            }
            const withEditNotice = <T extends object>(result: T) => ({ ...result, ...editNotice });

            // Step 2: Apply linked items via follow-up mutation if requested
            // GitLab API does NOT support linkedItemsWidget on WorkItemUpdateInput
            // so we must apply it via a separate workItemAddLinkedItems mutation
            if (linkType !== undefined && targetId !== undefined) {
              try {
                const linkResponse = await client.request(WORK_ITEM_ADD_LINKED_ITEMS, {
                  input: {
                    id: workItemGid,
                    workItemsIds: [toGid(targetId, 'WorkItem')],
                    linkType,
                  },
                });

                if (
                  linkResponse.workItemAddLinkedItems?.errors?.length &&
                  linkResponse.workItemAddLinkedItems.errors.length > 0
                ) {
                  // Link failed - return update result with warning
                  const cleanedResult = cleanWorkItemResponse(
                    updatedWorkItem as unknown as GitLabWorkItem,
                  );
                  return withEditNotice({
                    ...cleanedResult,
                    _warning: {
                      message: 'Work item updated successfully, but linked item could not be added',
                      failedProperties: {
                        linkedItem: {
                          targetId,
                          linkType,
                          error: linkResponse.workItemAddLinkedItems.errors.join(', '),
                        },
                      },
                    },
                  });
                }

                if (linkResponse.workItemAddLinkedItems?.workItem) {
                  // Return work item with linked items applied
                  return withEditNotice(
                    cleanWorkItemResponse(
                      linkResponse.workItemAddLinkedItems.workItem as unknown as GitLabWorkItem,
                    ),
                  );
                }

                // Link returned no work item but also no errors - return update result with warning
                const cleanedResult = cleanWorkItemResponse(
                  updatedWorkItem as unknown as GitLabWorkItem,
                );
                return withEditNotice({
                  ...cleanedResult,
                  _warning: {
                    message: 'Work item updated successfully, but linked item could not be added',
                    failedProperties: {
                      linkedItem: {
                        targetId,
                        linkType,
                        error: 'Add linked item returned no work item',
                      },
                    },
                  },
                });
              } catch (linkError) {
                // Link failed with exception - return update result with warning
                const cleanedResult = cleanWorkItemResponse(
                  updatedWorkItem as unknown as GitLabWorkItem,
                );
                return withEditNotice({
                  ...cleanedResult,
                  _warning: {
                    message: 'Work item updated successfully, but linked item could not be added',
                    failedProperties: {
                      linkedItem: {
                        targetId,
                        linkType,
                        error:
                          linkError instanceof Error
                            ? linkError.message
                            : 'Unknown error adding linked item',
                      },
                    },
                  },
                });
              }
            }

            return withEditNotice(
              cleanWorkItemResponse(updatedWorkItem as unknown as GitLabWorkItem),
            );
          }

          case 'delete': {
            const workItemId = input.id;

            // Get GraphQL client from ConnectionManager
            const connectionManager = ConnectionManager.getInstance();
            const client = connectionManager.getClient(getGitLabApiUrlFromContext());

            // Convert simple ID to GID for API call
            const workItemGid = toGid(workItemId, 'WorkItem');

            // Use GraphQL mutation for deleting work item
            const response = await client.request(DELETE_WORK_ITEM, { id: workItemGid });

            if (
              response.workItemDelete?.errors?.length &&
              response.workItemDelete.errors.length > 0
            ) {
              throw new Error(
                `GitLab GraphQL errors: ${response.workItemDelete.errors.join(', ')}`,
              );
            }

            // Return success indicator for deletion
            return { deleted: true };
          }

          case 'delete_timelog': {
            const { timelogId } = input;

            const connectionManager = ConnectionManager.getInstance();
            const client = connectionManager.getClient(getGitLabApiUrlFromContext());

            // Ensure the timelog ID is a valid GID
            const timelogGid = toGid(timelogId, 'Timelog');

            const response = await client.request(TIMELOG_DELETE, { id: timelogGid });

            if (
              response.timelogDelete?.errors?.length &&
              response.timelogDelete.errors.length > 0
            ) {
              throw new Error(`GitLab GraphQL errors: ${response.timelogDelete.errors.join(', ')}`);
            }

            return {
              deleted: true,
              timelog: response.timelogDelete?.timelog ?? null,
            };
          }

          case 'add_link': {
            const { id, targetId, linkType } = input;

            const connectionManager = ConnectionManager.getInstance();
            const client = connectionManager.getClient(getGitLabApiUrlFromContext());

            const response = await client.request(WORK_ITEM_ADD_LINKED_ITEMS, {
              input: {
                id: toGid(id, 'WorkItem'),
                workItemsIds: [toGid(targetId, 'WorkItem')],
                linkType,
              },
            });

            if (
              response.workItemAddLinkedItems?.errors?.length &&
              response.workItemAddLinkedItems.errors.length > 0
            ) {
              throw new Error(
                `GitLab GraphQL errors: ${response.workItemAddLinkedItems.errors.join(', ')}`,
              );
            }

            if (!response.workItemAddLinkedItems?.workItem) {
              throw new Error('Add linked item failed - no work item returned');
            }

            return cleanWorkItemResponse(
              response.workItemAddLinkedItems.workItem as unknown as GitLabWorkItem,
            );
          }

          case 'remove_link': {
            const { id, targetId } = input;

            const connectionManager = ConnectionManager.getInstance();
            const client = connectionManager.getClient(getGitLabApiUrlFromContext());

            // Note: GitLab API does NOT accept linkType for remove operation
            // Links are identified by source+target IDs only
            const response = await client.request(WORK_ITEM_REMOVE_LINKED_ITEMS, {
              input: {
                id: toGid(id, 'WorkItem'),
                workItemsIds: [toGid(targetId, 'WorkItem')],
              },
            });

            if (
              response.workItemRemoveLinkedItems?.errors?.length &&
              response.workItemRemoveLinkedItems.errors.length > 0
            ) {
              throw new Error(
                `GitLab GraphQL errors: ${response.workItemRemoveLinkedItems.errors.join(', ')}`,
              );
            }

            if (!response.workItemRemoveLinkedItems?.workItem) {
              throw new Error('Remove linked item failed - no work item returned');
            }

            return cleanWorkItemResponse(
              response.workItemRemoveLinkedItems.workItem as unknown as GitLabWorkItem,
            );
          }

          /* istanbul ignore next -- unreachable with Zod discriminatedUnion */
          default:
            throw new Error(`Unknown action: ${(input as { action: string }).action}`);
        }
      },
    },
  ],
]);

/**
 * Get read-only tool names from the registry
 */
export function getWorkitemsReadOnlyToolNames(): string[] {
  return ['browse_work_items'];
}

/**
 * Get all tool definitions from the registry
 */
export function getWorkitemsToolDefinitions(): EnhancedToolDefinition[] {
  return Array.from(workitemsToolRegistry.values());
}

/**
 * Get filtered tools based on read-only mode
 */
export function getFilteredWorkitemsTools(readOnlyMode: boolean = false): EnhancedToolDefinition[] {
  if (readOnlyMode) {
    const readOnlyNames = getWorkitemsReadOnlyToolNames();
    return Array.from(workitemsToolRegistry.values()).filter((tool) =>
      readOnlyNames.includes(tool.name),
    );
  }
  return getWorkitemsToolDefinitions();
}
