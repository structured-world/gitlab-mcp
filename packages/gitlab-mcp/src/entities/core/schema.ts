import { z } from 'zod';
import { flexibleBoolean, requiredId } from '../utils';

// ============================================================================
// CONSOLIDATED WRITE SCHEMAS - Discriminated union schema pattern
// Uses z.discriminatedUnion() for type-safe action handling.
// ============================================================================

// manage_project: discriminated union schema for create/fork/update/delete/archive/unarchive/transfer actions

// --- Shared fields for manage_project ---
const repoNamespaceField = z
  .string()
  .optional()
  .describe('Target namespace path. Omit for current user namespace.');
const repoIssuesEnabledField = flexibleBoolean.optional().describe('Enable issue tracking.');
const repoMrEnabledField = flexibleBoolean.optional().describe('Enable merge requests.');
const repoJobsEnabledField = flexibleBoolean.optional().describe('Enable CI/CD jobs.');
const repoWikiEnabledField = flexibleBoolean.optional().describe('Enable project wiki.');
const repoSnippetsEnabledField = flexibleBoolean.optional().describe('Enable code snippets.');
const repoLfsEnabledField = flexibleBoolean.optional().describe('Enable Git LFS.');
const repoRequestAccessEnabledField = flexibleBoolean.optional().describe('Allow access requests.');
const repoPipelineMergeField = flexibleBoolean
  .optional()
  .describe('Require passing pipelines for merge.');
const repoDiscussionMergeField = flexibleBoolean
  .optional()
  .describe('Require resolved discussions for merge.');

// --- Action: create ---
const CreateProjectSchema = z.object({
  action: z
    .literal('create')
    .describe(
      'Create a new project, blank or from a built-in or custom project template. A project from a template is filled in the background: the result reports provisioning.state importing, ready or failed, and browse_projects get shows import_status until the import finishes.',
    ),
  name: requiredId.describe('Project name.'),
  path: z
    .string()
    .optional()
    .describe(
      'Project path in URLs. Defaults to the name lowercased with other characters replaced by hyphens.',
    ),
  namespace: repoNamespaceField,
  description: z.string().optional().describe('Project description.'),
  visibility: z
    .enum(['private', 'internal', 'public'])
    .optional()
    .describe('Project visibility level.'),
  initialize_with_readme: flexibleBoolean
    .optional()
    .describe('Create initial README.md file. Not combined with a template.'),
  template_name: z
    .string()
    .optional()
    .describe(
      "Built-in project template to create the project from, such as 'rails', 'express' or 'hugo'. Not combined with template_project_id.",
    ),
  template_project_id: z.coerce
    .number()
    .int()
    .positive()
    .optional()
    .describe(
      'Premium+: ID of the custom project template (an instance-level template, or a group-level one with template_group_id) to create the project from.',
    ),
  template_group_id: z.coerce
    .number()
    .int()
    .positive()
    .optional()
    .describe(
      'Premium+: ID of the group holding the group-level custom template projects. Needs template_project_id; the new project must be inside the parent of that group.',
    ),
  issues_enabled: repoIssuesEnabledField,
  merge_requests_enabled: repoMrEnabledField,
  jobs_enabled: repoJobsEnabledField,
  wiki_enabled: repoWikiEnabledField,
  snippets_enabled: repoSnippetsEnabledField,
  lfs_enabled: repoLfsEnabledField,
  request_access_enabled: repoRequestAccessEnabledField,
  only_allow_merge_if_pipeline_succeeds: repoPipelineMergeField,
  only_allow_merge_if_all_discussions_are_resolved: repoDiscussionMergeField,
});

// --- Action: fork ---
const ForkProjectSchema = z.object({
  action: z.literal('fork').describe('Fork an existing project'),
  project_id: requiredId.describe('Source project to fork. Numeric ID or URL-encoded path.'),
  namespace: repoNamespaceField,
  namespace_path: z.string().optional().describe('Target namespace path for fork.'),
  fork_name: z
    .string()
    .optional()
    .describe("New name for forked project (maps to API 'name' parameter)."),
  fork_path: z
    .string()
    .optional()
    .describe("New path for forked project (maps to API 'path' parameter)."),
  issues_enabled: repoIssuesEnabledField,
  merge_requests_enabled: repoMrEnabledField,
  jobs_enabled: repoJobsEnabledField,
  wiki_enabled: repoWikiEnabledField,
  snippets_enabled: repoSnippetsEnabledField,
  lfs_enabled: repoLfsEnabledField,
  request_access_enabled: repoRequestAccessEnabledField,
  only_allow_merge_if_pipeline_succeeds: repoPipelineMergeField,
  only_allow_merge_if_all_discussions_are_resolved: repoDiscussionMergeField,
});

// --- Action: update ---
const UpdateProjectSchema = z.object({
  action: z.literal('update').describe('Update project settings'),
  project_id: requiredId.describe('Project ID or URL-encoded path.'),
  name: z.string().optional().describe('New project name.'),
  description: z.string().optional().describe('New project description.'),
  visibility: z
    .enum(['private', 'internal', 'public'])
    .optional()
    .describe('New visibility level.'),
  default_branch: z.string().optional().describe('Set default branch name.'),
  issues_enabled: repoIssuesEnabledField,
  merge_requests_enabled: repoMrEnabledField,
  jobs_enabled: repoJobsEnabledField,
  wiki_enabled: repoWikiEnabledField,
  snippets_enabled: repoSnippetsEnabledField,
  lfs_enabled: repoLfsEnabledField,
  request_access_enabled: repoRequestAccessEnabledField,
  only_allow_merge_if_pipeline_succeeds: repoPipelineMergeField,
  only_allow_merge_if_all_discussions_are_resolved: repoDiscussionMergeField,
  // Premium/Ultimate-only project attributes (stripped from the schema on Free instances).
  issues_template: z
    .string()
    .optional()
    .describe('Premium+: default description template for new issues.'),
  merge_requests_template: z
    .string()
    .optional()
    .describe('Premium+: default description template for new merge requests.'),
  merge_pipelines_enabled: flexibleBoolean
    .optional()
    .describe('Premium+: enable merged results pipelines.'),
  merge_trains_enabled: flexibleBoolean
    .optional()
    .describe('Premium+: enable merge trains (requires merge_pipelines_enabled).'),
  only_allow_merge_if_all_status_checks_passed: flexibleBoolean
    .optional()
    .describe('Ultimate: block merge until all external status checks pass.'),
  requirements_access_level: z
    .enum(['disabled', 'private', 'enabled'])
    .optional()
    .describe('Ultimate: requirements management access level.'),
  // GitLab Duo settings. GitLab skips any the instance cannot honour (missing
  // add-on or feature flag); those come back listed in `not_applied`.
  auto_duo_code_review_enabled: flexibleBoolean
    .optional()
    .describe(
      'Premium+: run GitLab Duo code review automatically on every merge request. Needs a Duo Enterprise add-on or Duo Agent Platform code review.',
    ),
  duo_remote_flows_enabled: flexibleBoolean
    .optional()
    .describe('Premium+: allow GitLab Duo Agent Platform flows to run in this project.'),
  duo_sast_fp_detection_enabled: flexibleBoolean
    .optional()
    .describe('Ultimate: let GitLab Duo flag likely false positives in SAST findings.'),
  duo_sast_vr_workflow_enabled: flexibleBoolean
    .optional()
    .describe('Ultimate: let GitLab Duo run the SAST vulnerability resolution workflow.'),
  duo_secret_detection_fp_enabled: flexibleBoolean
    .optional()
    .describe('Ultimate: let GitLab Duo flag likely false positives in secret detection findings.'),
  duo_dependency_bump_breaking_changes_enabled: flexibleBoolean
    .optional()
    .describe(
      'Ultimate: let GitLab Duo resolve breaking changes introduced by dependency version bumps.',
    ),
});

// --- Action: delete ---
const DeleteProjectSchema = z.object({
  action: z.literal('delete').describe('Delete a project permanently'),
  project_id: requiredId.describe('Project ID or URL-encoded path.'),
});

// --- Action: archive ---
const ArchiveProjectSchema = z.object({
  action: z.literal('archive').describe('Archive a project (read-only mode)'),
  project_id: requiredId.describe('Project ID or URL-encoded path.'),
});

// --- Action: unarchive ---
const UnarchiveProjectSchema = z.object({
  action: z.literal('unarchive').describe('Unarchive a project (restore from archive)'),
  project_id: requiredId.describe('Project ID or URL-encoded path.'),
});

// --- Action: transfer ---
const TransferProjectSchema = z.object({
  action: z.literal('transfer').describe('Transfer project to a different namespace'),
  project_id: requiredId.describe('Project ID or URL-encoded path.'),
  namespace: z.string().describe('Target namespace ID or path to transfer to.'),
});

// --- Action: restore ---
const RestoreProjectSchema = z.object({
  action: z
    .literal('restore')
    .describe(
      'Restore a soft-deleted project within its deletion cooldown window (default 7 days). Fails once the project has been purged. On GitLab Free needs 18.0+. Requires project Owner or instance Administrator.',
    ),
  project_id: requiredId.describe('Project ID or URL-encoded path of the project to restore.'),
});

// --- Discriminated union combining all actions ---
export const ManageProjectSchema = z.discriminatedUnion('action', [
  CreateProjectSchema,
  ForkProjectSchema,
  UpdateProjectSchema,
  DeleteProjectSchema,
  ArchiveProjectSchema,
  UnarchiveProjectSchema,
  TransferProjectSchema,
  RestoreProjectSchema,
]);

// ============================================================================
// manage_namespace: discriminated union schema for create/update/delete actions
// ============================================================================

// --- Action: create ---
const CreateNamespaceSchema = z.object({
  action: z.literal('create').describe('Create a new group/namespace'),
  name: z.string().describe('Group display name.'),
  path: z.string().describe('Group path for URLs (URL-safe).'),
  description: z.string().optional().describe('Group description.'),
  visibility: z
    .enum(['private', 'internal', 'public'])
    .optional()
    .default('private')
    .describe('Group visibility level.'),
  parent_id: z.number().optional().describe('Parent group ID for subgroup.'),
  lfs_enabled: z.boolean().optional().describe('Enable Git LFS.'),
  request_access_enabled: z.boolean().optional().describe('Allow access requests.'),
  default_branch_protection: z
    .number()
    .optional()
    .describe('Branch protection level: 0=none, 1=partial, 2=full.'),
  avatar: z.string().optional().describe('Group avatar URL.'),
  // Premium/Ultimate-only group attributes (stripped from the schema on Free instances).
  membership_lock: z
    .boolean()
    .optional()
    .describe('Premium+: prevent members from being added directly to projects in this group.'),
  wiki_access_level: z
    .enum(['disabled', 'private', 'enabled'])
    .optional()
    .describe('Premium+: group wiki access level.'),
});

// --- Action: update ---
const UpdateNamespaceSchema = z.object({
  action: z.literal('update').describe('Update group settings'),
  group_id: requiredId.describe('Group ID or URL-encoded path.'),
  name: z.string().optional().describe('New group name.'),
  path: z.string().optional().describe('New group path (URL-safe).'),
  description: z.string().optional().describe('New group description.'),
  visibility: z
    .enum(['private', 'internal', 'public'])
    .optional()
    .describe('New visibility level.'),
  lfs_enabled: z.boolean().optional().describe('Enable Git LFS.'),
  request_access_enabled: z.boolean().optional().describe('Allow access requests.'),
  default_branch_protection: z
    .number()
    .optional()
    .describe('Branch protection level: 0=none, 1=partial, 2=full.'),
  // Premium/Ultimate-only group attributes (stripped from the schema on Free instances).
  membership_lock: z
    .boolean()
    .optional()
    .describe('Premium+: prevent members from being added directly to projects in this group.'),
  wiki_access_level: z
    .enum(['disabled', 'private', 'enabled'])
    .optional()
    .describe('Premium+: group wiki access level.'),
  ip_restriction_ranges: z
    .string()
    .optional()
    .describe('Premium+: comma-separated CIDR ranges that may access the group.'),
  allowed_email_domains_list: z
    .string()
    .optional()
    .describe('Premium+: comma-separated email domains allowed for group membership.'),
  unique_project_download_limit: z
    .number()
    .optional()
    .describe('Ultimate: max unique project downloads per user before action is taken.'),
  auto_duo_code_review_enabled: z
    .boolean()
    .optional()
    .describe(
      'Premium+: run GitLab Duo code review automatically on merge requests in this group, cascading to its subgroups and projects. Needs a Duo Enterprise add-on or Duo Agent Platform code review; reported in `not_applied` when GitLab skips it.',
    ),
});

// --- Action: delete ---
const DeleteNamespaceSchema = z.object({
  action: z.literal('delete').describe('Delete a group permanently'),
  group_id: requiredId.describe('Group ID or URL-encoded path.'),
});

// --- Action: restore ---
const RestoreNamespaceSchema = z.object({
  action: z
    .literal('restore')
    .describe(
      'Restore a soft-deleted group within its deletion cooldown window. On GitLab Free needs ' +
        '18.0+. Requires group Owner or instance Administrator.',
    ),
  group_id: requiredId.describe('Group ID or URL-encoded path of the group to restore.'),
});

// --- Discriminated union combining all actions ---
export const ManageNamespaceSchema = z.discriminatedUnion('action', [
  CreateNamespaceSchema,
  UpdateNamespaceSchema,
  DeleteNamespaceSchema,
  RestoreNamespaceSchema,
]);

// ============================================================================
// manage_todos - CQRS Command Tool (discriminated union schema)
// Actions: mark_done, mark_all_done, restore
//
// Uses z.discriminatedUnion() to define action-specific parameters.
// Benefits:
// - Each action has ONLY its relevant parameters (token savings)
// - TypeScript type narrowing in handlers
// - Filtering denied actions removes their exclusive parameters from schema
// - JSON Schema outputs oneOf which is flattened for AI clients at runtime
// ============================================================================

// --- Mark done action: marks a single todo as done ---
const MarkDoneTodoSchema = z.object({
  action: z.literal('mark_done').describe('Mark a single todo as done'),
  id: z.number().int().positive().describe('Todo ID to mark as done'),
});

// --- Mark all done action: marks all todos as done ---
const MarkAllDoneTodosSchema = z.object({
  action: z.literal('mark_all_done').describe('Mark all todos as done (clears entire queue)'),
});

// --- Restore action: restores a todo to pending state ---
const RestoreTodoSchema = z.object({
  action: z.literal('restore').describe('Restore a completed todo to pending state'),
  id: z.number().int().positive().describe('Todo ID to restore'),
});

// --- Discriminated union combining all actions ---
export const ManageTodosSchema = z.discriminatedUnion('action', [
  MarkDoneTodoSchema,
  MarkAllDoneTodosSchema,
  RestoreTodoSchema,
]);

// ============================================================================
// TYPE EXPORTS
// ============================================================================

export type ManageProjectOptions = z.infer<typeof ManageProjectSchema>;
export type ManageNamespaceOptions = z.infer<typeof ManageNamespaceSchema>;
export type ManageTodosOptions = z.infer<typeof ManageTodosSchema>;
