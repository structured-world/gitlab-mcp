import { gql } from 'graphql-tag';
import type { TypedDocumentNode } from '@graphql-typed-document-node/core';
import type { GraphQLClient } from '../../graphql/client';
import { toGid } from '../../utils/idConversion';
import { graphqlSupports } from '../instance-version';

/** One work item, named by its global ID or by its namespace path and IID. */
export interface WorkItemLookup {
  namespace?: string;
  iid?: string;
  id?: string;
}

type Variables = Record<string, unknown>;
type IidVariables<V> = V & { namespacePath: string; iid: string };
type CollectionResult<T> = { container: { items: { nodes: T[] } | null } | null };

/** The documents that read the same selection of one work item through each lookup. */
export interface LookupQueries<T, V extends Variables> {
  byId: TypedDocumentNode<{ item: T | null }, V & { id: string }>;
  byNamespace: TypedDocumentNode<{ container: { item: T | null } | null }, IidVariables<V>>;
  byProject: TypedDocumentNode<CollectionResult<T>, IidVariables<V>>;
  byGroup: TypedDocumentNode<CollectionResult<T>, IidVariables<V>>;
}

/**
 * Build the lookups of one work item selection. `variables` declares the selection's own
 * variables (for example `, $first: Int!`), appended after the lookup's.
 */
export function lookupQueries<T, V extends Variables>(
  name: string,
  fields: string,
  variables = '',
): LookupQueries<T, V> {
  const collection = (kind: 'project' | 'group') => gql`
    query ${name}ByCollection($namespacePath: ID!, $iid: String!${variables}) {
      container: ${kind}(fullPath: $namespacePath) {
        items: workItems(iid: $iid, first: 1) {
          nodes { ${fields} }
        }
      }
    }
  `;
  return {
    byId: gql`
      query ${name}ById($id: WorkItemID!${variables}) {
        item: workItem(id: $id) { ${fields} }
      }
    `,
    byNamespace: gql`
      query ${name}ByIid($namespacePath: ID!, $iid: String!${variables}) {
        container: namespace(fullPath: $namespacePath) {
          item: workItem(iid: $iid) { ${fields} }
        }
      }
    `,
    byProject: collection('project'),
    byGroup: collection('group'),
  };
}

/**
 * Read one work item through the lookup the instance supports: namespace + IID takes
 * priority, through Namespace.workItem where the schema has it and the project, then the
 * group, work item collections where it does not. Null when it is missing or not visible.
 */
export async function fetchWorkItem<T, V extends Variables>(
  client: GraphQLClient,
  queries: LookupQueries<T, V>,
  lookup: WorkItemLookup,
  variables: V,
  responseBytes?: number,
): Promise<T | null> {
  const { namespace, iid, id } = lookup;
  if (namespace !== undefined && iid !== undefined) {
    const vars = { ...variables, namespacePath: namespace, iid };
    if (graphqlSupports('Namespace', 'workItem')) {
      const { container } = await client.request(
        queries.byNamespace,
        vars,
        undefined,
        responseBytes,
      );
      return container?.item ?? null;
    }
    const project = await client.request(queries.byProject, vars, undefined, responseBytes);
    if (project.container) return project.container.items?.nodes[0] ?? null;
    if (!graphqlSupports('Group', 'workItems')) return null;
    const group = await client.request(queries.byGroup, vars, undefined, responseBytes);
    return group.container?.items?.nodes[0] ?? null;
  }
  // The schemas require one complete lookup and give namespace + IID priority.
  if (id === undefined) throw new Error('Work item ID is required');
  const result = await client.request(
    queries.byId,
    { ...variables, id: toGid(id, 'WorkItem') },
    undefined,
    responseBytes,
  );
  return result.item;
}
