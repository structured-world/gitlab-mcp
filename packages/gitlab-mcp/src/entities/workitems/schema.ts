import { z } from 'zod';
import { flexibleBoolean } from '../utils';
import {
  WorkItemIdSchema,
  WorkItemTypeEnumSchema,
  WorkItemStateEventSchema,
} from './schema-readonly';

// ============================================================================
// manage_work_item - CQRS Command Tool (discriminated union schema)
// Actions: create, update, delete, delete_timelog, add_link, remove_link, reorder,
// comment, reply, resolve_thread
// Uses z.discriminatedUnion() for type-safe action handling.
// Schema pipeline flattens to flat JSON Schema for AI clients that don't support oneOf.
// ============================================================================

/**
 * CRITICAL: GitLab Work Items Hierarchy Rules for MCP Agents
 *
 * Work items in GitLab have STRICT level restrictions that CANNOT be violated:
 *
 * GROUP LEVEL ONLY (use group path in namespace):
 * - Epic work items - ONLY exist at group level, NEVER at project level
 * - Use namespace like "my-group" or "parent-group/sub-group"
 *
 * PROJECT LEVEL ONLY (use project path in namespace):
 * - Issue work items - ONLY exist at project level, NEVER at group level
 * - Task work items - ONLY exist at project level, NEVER at group level
 * - Bug work items - ONLY exist at project level, NEVER at group level
 * - Use namespace like "group/project" or "group/subgroup/project"
 *
 * FORBIDDEN PATTERNS (will always fail):
 * - Creating Epic with project namespace
 * - Creating Issue/Task/Bug with group namespace
 *
 * EXAMPLES:
 * Epic: namespace="my-group", workItemType="EPIC"
 * Issue: namespace="my-group/my-project", workItemType="ISSUE"
 * Task: namespace="my-group/my-project", workItemType="TASK"
 * Epic: namespace="my-group/my-project" (WRONG - will fail)
 * Issue: namespace="my-group" (WRONG - will fail)
 */

// --- Shared fields ---
const workItemIdField = WorkItemIdSchema.describe(
  "Work item ID - use numeric ID from list results (e.g., '5953')",
);

// --- Link type enum (matches GitLab GraphQL API values directly, see #177) ---
const LinkTypeSchema = z
  .enum(['BLOCKS', 'BLOCKED_BY', 'RELATED'])
  .describe(
    'Relationship type: BLOCKS (this blocks target), BLOCKED_BY (this is blocked by target), RELATED (general relationship)',
  );

// --- Date validation pattern ---
const DateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format');

// --- Action: create ---
const CreateWorkItemSchema = z.object({
  action: z.literal('create').describe('Create a new work item'),
  namespace: z
    .string()
    .describe(
      'CRITICAL: Namespace path (group OR project). For Epics use GROUP path (e.g. "my-group"). For Issues/Tasks use PROJECT path (e.g. "my-group/my-project").',
    ),
  workItemType: WorkItemTypeEnumSchema.describe('Type of work item'),
  title: z.string().describe('Title of the work item'),
  description: z.string().optional().describe('Description of the work item'),
  assigneeIds: z.array(z.string()).optional().describe('Array of assignee user IDs'),
  labelIds: z.array(z.string()).optional().describe('Array of label IDs'),
  milestoneId: z.string().optional().describe('Milestone ID'),
  // Free tier: dates
  startDate: DateSchema.optional().describe('Start date in YYYY-MM-DD format'),
  dueDate: DateSchema.optional().describe('Due date in YYYY-MM-DD format'),
  // Free tier: hierarchy
  parentId: z
    .string()
    .min(1)
    .optional()
    .describe('Parent work item ID to set hierarchy relationship'),
  childrenIds: z
    .array(z.string().min(1))
    .optional()
    .describe('Array of child work item IDs to add'),
  // Free tier: time tracking
  // NOTE: timeEstimate is applied via update after create (GitLab API limitation)
  timeEstimate: z
    .string()
    .optional()
    .describe(
      'Time estimate (e.g. "1h 30m", "2d"). Applied via update after create. Check _warning in response if application failed.',
    ),
  // Premium tier
  isFixed: z
    .boolean()
    .optional()
    .describe('Fixed dates - not inherited from children (Premium tier)'),
  weight: z.number().int().min(0).optional().describe('Story points / weight value (Premium tier)'),
  iterationId: z
    .string()
    .min(1)
    .optional()
    .describe('Iteration/sprint ID to assign (Premium tier)'),
  progressCurrentValue: z
    .number()
    .int()
    .min(0)
    .max(100)
    .optional()
    .describe('Current progress value 0-100 for OKR key results (Premium tier)'),
  // Ultimate tier
  healthStatus: z
    .enum(['onTrack', 'needsAttention', 'atRisk'])
    .optional()
    .describe('Health status indicator (Ultimate tier)'),
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/, 'Color must be hex format like #FF5733')
    .optional()
    .describe('Custom hex color for epics (Ultimate tier)'),
});

/** Most exact-fragment replacements one update applies to a description. */
const DESCRIPTION_EDITS_MAX = 100;

// --- Action: update ---
const UpdateWorkItemSchema = z
  .object({
    action: z.literal('update').describe('Update an existing work item'),
    id: workItemIdField,
    title: z.string().optional().describe('Title of the work item'),
    description: z
      .string()
      .optional()
      .describe('Complete new description, replacing the current one. Excludes description_edits.'),
    description_edits: z
      .array(
        z.object({
          old_text: z
            .string()
            .min(1)
            .describe('Exact text of the current description to replace; must occur exactly once'),
          new_text: z.string().describe('Text that takes its place (empty to delete it)'),
        }),
      )
      .min(1)
      .max(DESCRIPTION_EDITS_MAX)
      .optional()
      .describe(
        'Replace exact fragments of the current description instead of sending all of it; the rest stays byte for byte. Edits may not overlap or add a quick action line. GitLab has no atomic check, so a change saved by someone else between the read and the write is overwritten. Excludes description.',
      ),
    dry_run: flexibleBoolean
      .optional()
      .describe(
        'With description_edits only: return the diff of the edited description without saving anything',
      ),
    assigneeIds: z.array(z.string()).optional().describe('Array of assignee user IDs'),
    labelIds: z
      .array(z.string())
      .optional()
      .describe(
        'Array of label IDs to SET (replaces all existing labels). Cannot be used with addLabelIds or removeLabelIds.',
      ),
    addLabelIds: z
      .array(z.string())
      .optional()
      .describe(
        'Array of label IDs to ADD to existing labels. Can be used with removeLabelIds. Cannot be used with labelIds.',
      ),
    removeLabelIds: z
      .array(z.string())
      .optional()
      .describe(
        'Array of label IDs to REMOVE from existing labels. Can be used with addLabelIds. Cannot be used with labelIds.',
      ),
    milestoneId: z.string().optional().describe('Milestone ID'),
    state: WorkItemStateEventSchema.optional().describe(
      'State event for the work item (CLOSE, REOPEN)',
    ),
    // Linked items (applied via follow-up mutation after update)
    linkType: LinkTypeSchema.optional().describe(
      'Relationship type to create. Use with targetId to link work items during update. Applied via separate mutation after the main update.',
    ),
    targetId: WorkItemIdSchema.optional().describe(
      'Target work item ID to link to. Use with linkType to create a relationship during update.',
    ),
    // Free tier: dates
    startDate: DateSchema.nullable()
      .optional()
      .describe('Start date in YYYY-MM-DD format (null to clear)'),
    dueDate: DateSchema.nullable()
      .optional()
      .describe('Due date in YYYY-MM-DD format (null to clear)'),
    // Free tier: hierarchy
    parentId: z
      .string()
      .min(1)
      .nullable()
      .optional()
      .describe('Parent work item ID (null to unlink parent)'),
    childrenIds: z
      .array(z.string().min(1))
      .optional()
      .describe('Array of child work item IDs to add'),
    // Free tier: time tracking
    timeEstimate: z
      .string()
      .optional()
      .describe('Time estimate in human-readable format (e.g. "1h 30m", "2d", "0h" to clear)'),
    timeSpent: z
      .string()
      .optional()
      .describe('Time spent to log as timelog entry (e.g. "2h", "1h 30m")'),
    timeSpentAt: z
      .string()
      .optional()
      .describe('When time was spent in ISO 8601 format (defaults to now)'),
    timeSpentSummary: z
      .string()
      .optional()
      .describe('Summary/description of work done for the timelog entry'),
    // Premium tier
    isFixed: z
      .boolean()
      .optional()
      .describe('Fixed dates - not inherited from children (Premium tier)'),
    weight: z
      .number()
      .int()
      .min(0)
      .nullable()
      .optional()
      .describe('Story points / weight value, null to clear (Premium tier)'),
    iterationId: z
      .string()
      .min(1)
      .nullable()
      .optional()
      .describe('Iteration/sprint ID, null to unassign (Premium tier)'),
    progressCurrentValue: z
      .number()
      .int()
      .min(0)
      .max(100)
      .optional()
      .describe('Current progress value 0-100 for OKR key results (Premium tier)'),
    // Ultimate tier
    healthStatus: z
      .enum(['onTrack', 'needsAttention', 'atRisk'])
      .nullable()
      .optional()
      .describe('Health status indicator, null to clear (Ultimate tier)'),
    color: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/, 'Color must be hex format like #FF5733')
      .optional()
      .describe('Custom hex color for epics (Ultimate tier)'),
    // Ultimate tier: verification status for requirements
    verificationStatus: z
      .enum(['PASSED', 'FAILED'])
      .optional()
      .describe(
        'Set verification status for requirement work items: PASSED or FAILED (Ultimate tier). Creates a test report internally.',
      ),
  })
  .superRefine((input, ctx) => {
    if (input.description !== undefined && input.description_edits !== undefined)
      ctx.addIssue({
        code: 'custom',
        path: ['description_edits'],
        message: 'Provide either description or description_edits, not both',
      });
    if (input.dry_run !== true) return;
    if (input.description_edits === undefined)
      ctx.addIssue({
        code: 'custom',
        path: ['dry_run'],
        message: 'dry_run previews description_edits; provide them',
      });
    // A preview covers the description only, so other changes in the same call would be
    // neither previewed nor saved.
    const others = Object.entries(input).filter(
      ([key, value]) =>
        value !== undefined && !['action', 'id', 'description_edits', 'dry_run'].includes(key),
    );
    if (others.length > 0)
      ctx.addIssue({
        code: 'custom',
        path: ['dry_run'],
        message: `dry_run previews description_edits only; send ${others.map(([key]) => key).join(', ')} without dry_run`,
      });
  });

// --- Action: delete ---
const DeleteWorkItemSchema = z.object({
  action: z.literal('delete').describe('Delete a work item'),
  id: workItemIdField,
});

// --- Action: delete_timelog ---
const DeleteTimelogSchema = z.object({
  action: z.literal('delete_timelog').describe('Delete a time tracking entry from a work item'),
  timelogId: z
    .string()
    .min(1)
    .describe(
      "Global ID of the timelog entry (gid://gitlab/Timelog/N) — obtain from work item's TIME_TRACKING widget via browse_work_items get action",
    ),
});

// --- Action: add_link ---
const AddLinkSchema = z.object({
  action: z.literal('add_link').describe('Add a relationship link between two work items'),
  id: workItemIdField.describe('Source work item ID'),
  targetId: WorkItemIdSchema.describe('Target work item ID to link to'),
  linkType: LinkTypeSchema,
});

// --- Action: remove_link ---
const RemoveLinkSchema = z.object({
  action: z.literal('remove_link').describe('Remove a relationship link between two work items'),
  id: workItemIdField.describe('Source work item ID'),
  targetId: WorkItemIdSchema.describe('Target work item ID to unlink'),
  // Note: linkType is NOT used by GitLab API for remove - links identified by source+target only
});

const reorderId = z
  .string()
  .regex(/^(?:gid:\/\/gitlab\/WorkItem\/)?[1-9]\d*$/, 'Expected a positive work item ID');

const ReorderWorkItemSchema = z
  .object({
    action: z
      .literal('reorder')
      .describe('Reorder an issue card without changing its list or hierarchy'),
    id: reorderId.describe('Global work item ID of the issue to move, not its project-local IID'),
    beforeId: reorderId.optional().describe('Global work item ID to place the issue before'),
    afterId: reorderId.optional().describe('Global work item ID to place the issue after'),
  })
  .superRefine((input, ctx) => {
    if (input.beforeId === undefined && input.afterId === undefined)
      ctx.addIssue({ code: 'custom', message: 'Provide beforeId or afterId' });
    const simple = (id: string): string => id.slice(id.lastIndexOf('/') + 1);
    for (const field of ['beforeId', 'afterId'] as const) {
      const value = input[field];
      if (value !== undefined && simple(value) === simple(input.id))
        ctx.addIssue({
          code: 'custom',
          path: [field],
          message: 'An issue cannot be its own neighbour',
        });
    }
    if (
      input.beforeId !== undefined &&
      input.afterId !== undefined &&
      simple(input.beforeId) === simple(input.afterId)
    )
      ctx.addIssue({ code: 'custom', message: 'The two neighbours must be different issues' });
  });

export type ReorderWorkItemInput = z.infer<typeof ReorderWorkItemSchema>;

// --- Actions: comment, reply, resolve_thread ---
// GitLab caps note text at 1,000,000 characters.
const NOTE_MAX_LENGTH = 1_000_000;

const noteTarget = {
  namespace: z
    .string()
    .min(1)
    .optional()
    .describe("Namespace path of the work item (group for epics, e.g. 'group/project')"),
  iid: z
    .string()
    .min(1)
    .optional()
    .describe("Internal ID from the URL (e.g. '95'). Use with namespace."),
  id: WorkItemIdSchema.optional(),
};

const noteBody = z
  .string()
  .min(1)
  .max(NOTE_MAX_LENGTH)
  .describe(
    'Markdown text of the note. A line starting with / outside a code block is refused, so the text cannot run a GitLab quick action.',
  );

const internalNote = z
  .boolean()
  .optional()
  .describe(
    'Post as an internal note, visible only to members with at least the Reporter role. A reply takes the visibility of its thread.',
  );

const discussionIdField = z
  .string()
  .min(1)
  .describe(
    'Discussion ID from browse_work_items list_discussions (gid://gitlab/Discussion/<id> or the bare <id>); it must be a thread of this work item',
  );

/** A note names its work item by namespace + IID or by global ID. */
function requireNoteTarget(
  input: { namespace?: string; iid?: string; id?: string },
  ctx: z.RefinementCtx,
) {
  if ((input.namespace === undefined || input.iid === undefined) && input.id === undefined) {
    ctx.addIssue({
      code: 'custom',
      path: ['id'],
      message: "Either 'id' (global ID) or both 'namespace' and 'iid' (from URL) must be provided",
    });
  }
}

const CommentWorkItemSchema = z
  .object({
    action: z.literal('comment').describe('Add a comment to a work item (issue, task, epic)'),
    ...noteTarget,
    body: noteBody,
    internal: internalNote,
  })
  .superRefine(requireNoteTarget);

const ReplyWorkItemSchema = z
  .object({
    action: z.literal('reply').describe("Reply to a thread of a work item's discussion"),
    ...noteTarget,
    discussion_id: discussionIdField,
    body: noteBody,
    internal: internalNote,
  })
  .superRefine(requireNoteTarget);

const ResolveWorkItemThreadSchema = z
  .object({
    action: z
      .literal('resolve_thread')
      .describe('Resolve or reopen a resolvable thread of a work item'),
    ...noteTarget,
    discussion_id: discussionIdField,
    resolved: z.boolean().describe('true resolves the thread, false reopens it'),
  })
  .superRefine(requireNoteTarget);

export type CommentWorkItemInput = z.infer<typeof CommentWorkItemSchema>;
export type ReplyWorkItemInput = z.infer<typeof ReplyWorkItemSchema>;
export type ResolveWorkItemThreadInput = z.infer<typeof ResolveWorkItemThreadSchema>;

// --- Discriminated union combining all actions ---
export const ManageWorkItemSchema = z.discriminatedUnion('action', [
  CreateWorkItemSchema,
  UpdateWorkItemSchema,
  DeleteWorkItemSchema,
  DeleteTimelogSchema,
  AddLinkSchema,
  RemoveLinkSchema,
  ReorderWorkItemSchema,
  CommentWorkItemSchema,
  ReplyWorkItemSchema,
  ResolveWorkItemThreadSchema,
]);

// ============================================================================
// Type exports
// ============================================================================

export type ManageWorkItemInput = z.infer<typeof ManageWorkItemSchema>;
