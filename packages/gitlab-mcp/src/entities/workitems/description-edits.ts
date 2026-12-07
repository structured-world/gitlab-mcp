import { gql } from 'graphql-tag';
import type { TypedDocumentNode } from '@graphql-typed-document-node/core';
import type { GraphQLClient } from '../../graphql/client';
import { applyEdits, EditTooLargeError, type EditSubject, type TextEdit } from '../files/edit';
import {
  certainQuickActionLines,
  instanceQuickActionSyntaxes,
  quickActionLines,
} from './quick-actions';

/**
 * Said with every description edit: neither workItemUpdate nor the REST issue update takes
 * a lock version, so nothing makes the read and the write of the description atomic.
 */
export const DESCRIPTION_RACE_NOTE =
  'GitLab has no atomic check for description edits: the edits were applied to the description as read just before saving, and a change saved by someone else in between is overwritten.';

/** Said when GitLab returns a description other than the edited one. */
export const DESCRIPTION_MISMATCH_WARNING =
  'GitLab saved a description that differs from the edited one, either through its own processing or a change saved at the same time; read the work item and check its description.';

// The characters Ruby's String#rstrip removes: NUL, tab, LF, VT, FF, CR and space.
const RUBY_SPACE = new Set(['\0', '\t', '\n', '\v', '\f', '\r', ' ']);

function rubyRstrip(text: string): string {
  let end = text.length;
  while (end > 0 && RUBY_SPACE.has(text[end - 1])) end--;
  return text.slice(0, end);
}

/**
 * Whether GitLab saved the edited description. Its quick action pass deletes every CR and
 * strips trailing whitespace before saving (Gitlab::QuickActions::Extractor#perform_regex);
 * without the quick action permission the text is saved as sent.
 */
export function savedAsEdited(saved: string, edited: string): boolean {
  return saved === edited || saved === rubyRstrip(edited.replaceAll('\r', ''));
}

// The description edit schema has no replace_all: every fragment names one place.
const DESCRIPTION_SUBJECT: EditSubject = { name: 'the description', replaceAll: false };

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
 * Command lines GitLab may run in `after` that it surely ran in `before`, counted per line.
 * GitLab skips on update only the commands its extractor finds in the old description
 * (QuickActions::InterpretService#execute_with_original_text), so a line that was inert there
 * (in a fence or an HTML block) is not exempt: an edit taking its wrapper away would run it.
 */
function addedQuickActions(before: string, after: string): string[] {
  const added: string[] = [];
  for (const syntax of instanceQuickActionSyntaxes()) {
    const running = new Map<string, number>();
    for (const line of certainQuickActionLines(before, syntax))
      running.set(line, (running.get(line) ?? 0) + 1);
    for (const line of quickActionLines(after, [syntax])) {
      const left = running.get(line) ?? 0;
      if (left > 0) running.set(line, left - 1);
      else added.push(line);
    }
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
    result = applyEdits('description', before, edits, undefined, DESCRIPTION_SUBJECT);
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
