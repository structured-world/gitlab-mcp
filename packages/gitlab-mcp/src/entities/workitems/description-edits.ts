import { gql } from 'graphql-tag';
import type { TypedDocumentNode } from '@graphql-typed-document-node/core';
import type { GraphQLClient } from '../../graphql/client';
import { applyEdits, EditTooLargeError, type TextEdit } from '../files/edit';
import { instanceQuickActionSyntaxes, quickActionLines } from './notes';

/**
 * Said with every description edit: neither workItemUpdate nor the REST issue update takes
 * a lock version, so nothing makes the read and the write of the description atomic.
 */
export const DESCRIPTION_RACE_NOTE =
  'GitLab has no atomic check for description edits: the edits were applied to the description as read just before saving, and a change saved by someone else in between is overwritten.';

const READ_DESCRIPTION: TypedDocumentNode<
  {
    workItem: {
      id: string;
      widgets: Array<{ type: string; description?: string | null }>;
    } | null;
  },
  { id: string }
> = gql`
  query WorkItemDescriptionForEdit($id: WorkItemID!) {
    workItem(id: $id) {
      id
      widgets {
        type
        ... on WorkItemWidgetDescription {
          description
        }
      }
    }
  }
`;

/** A description edit worked out against the current description, before anything is saved. */
export interface DescriptionEditPlan {
  after: string;
  diff: string;
  diff_truncated: boolean;
}

/** The description of a work item widget list, or undefined when the type has none. */
function descriptionOf(
  widgets: ReadonlyArray<{ type: string; description?: string | null }> | undefined,
): string | undefined {
  const widget = widgets?.find((entry) => entry.type === 'DESCRIPTION');
  return widget ? (widget.description ?? '') : undefined;
}

/**
 * Command lines of `after` that `before` does not already hold, counted per line: an edit
 * may move or keep a quick action line that was there, never add one GitLab would run.
 */
function addedQuickActions(before: string, after: string): string[] {
  const syntaxes = instanceQuickActionSyntaxes();
  const existing = new Map<string, number>();
  for (const line of quickActionLines(before, syntaxes))
    existing.set(line, (existing.get(line) ?? 0) + 1);
  const added: string[] = [];
  for (const line of quickActionLines(after, syntaxes)) {
    const left = existing.get(line) ?? 0;
    if (left > 0) existing.set(line, left - 1);
    else added.push(line);
  }
  return added;
}

/**
 * Read the current description and apply the edits to it. Every fragment must occur exactly
 * once, edits may not overlap, the result must stay within GitLab's 1 MiB description limit
 * and may not add a line GitLab would run as a quick action; nothing is saved here.
 */
export async function planDescriptionEdits(
  client: GraphQLClient,
  workItemGid: string,
  edits: readonly TextEdit[],
): Promise<DescriptionEditPlan> {
  const { workItem } = await client.request(READ_DESCRIPTION, { id: workItemGid });
  if (!workItem) throw new Error('Work item not found or not accessible');
  const before = descriptionOf(workItem.widgets);
  if (before === undefined) throw new Error('This work item type has no description');
  let result;
  try {
    result = applyEdits('description', before, edits, undefined, 'the description');
  } catch (error) {
    if (error instanceof EditTooLargeError)
      throw new Error(
        `The edited description would be ${error.size} bytes, over GitLab's ${error.limit}-byte limit`,
        { cause: error },
      );
    throw error;
  }
  const added = addedQuickActions(before, result.text);
  if (added.length > 0)
    throw new Error(
      `The edits add a line GitLab would run as a quick action (${added[0].slice(0, 40)}); indent it or put it in a code block`,
    );
  return {
    after: result.text,
    diff: result.diff,
    diff_truncated: result.diff_truncated,
  };
}
