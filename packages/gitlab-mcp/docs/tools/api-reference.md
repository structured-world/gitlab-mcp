# GitLab MCP Tools Reference

> Auto-generated from source code. Do not edit manually.
> Generated: 2026-12-09 | Tools: 67 | Version: 13.8.0

## Table of Contents

- [Projects & Repository (12)](#projects-&-repository)
- [Collaboration (10)](#collaboration)
- [Planning (7)](#planning)
- [CI/CD (4)](#ci/cd)
- [Integrations & Content (8)](#integrations-&-content)
- [Discovery (1)](#discovery)
- [Session (1)](#session)
- [Other (24)](#other)

---

## Projects & Repository

### browse_projects [tier: Free]

Find, list, or inspect GitLab projects. Actions: search (find by name/topic across GitLab), list (browse accessible projects or group projects), get (retrieve full project details). Related: manage_project to create/update/delete projects.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `search` | Free | Find projects by criteria using global search API |
| `list` | Free | Browse accessible projects with optional group scope |
| `get` | Free | Retrieve specific project details |

#### Parameters

**Action `get`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `project_id` | string | Yes | Project identifier. Numeric ID or URL-encoded path (e.g., "42" or "gitlab-org%2Fgitlab"). |
| `license` | boolean | No | Include license information. |
| `statistics` | boolean | No | Include repository statistics. |

**Action `list`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `simple` | boolean | Yes | Return minimal fields for faster response. Default: true. |
| `active` | boolean | No | Filter by active status. true = exclude archived AND pending-deletion projects; false = only archived/pending-deletion. Uses the native GitLab 18.5+ filter; on older instances it falls back to the archived filter (pending-deletion projects are already hidden from default listings). When omitted, active projects are listed as before. |
| `archived` | boolean | No | Filter by archive status. true=archived only, false=active only. |
| `group_id` | string | No | Group ID to list projects within. If omitted, lists YOUR accessible projects. |
| `include_deleted` | boolean | No | Include projects pending deletion (soft-deleted, within the cooldown window). Admin only: lists projects scheduled for purge so they can be reviewed or restored. Ignored for group_id scope. |
| `include_subgroups` | boolean | No | Include projects from subgroups (requires group_id). |
| `marked_for_deletion_on` | string | No | Filter projects scheduled for deletion on this exact date (YYYY-MM-DD). Premium/Ultimate only. Combine with include_deleted to review projects purging on a given day. Ignored for group_id scope. |
| `membership` | boolean | No | Show only projects where you have membership. |
| `order_by` | string | No | Sort field for results. |
| `owned` | boolean | No | Show only projects you own (not just member of). |
| `page` | integer | No | Page number |
| `search` | string | No | Text filter for list action (filters results by name/description). |
| `sort` | string | No | Sort direction: asc or desc. |
| `starred` | boolean | No | Show only starred/favorited projects. |
| `visibility` | string | No | Filter by visibility: public, internal, or private. |
| `with_programming_language` | string | No | Filter by programming language (e.g., "javascript", "python"). |
| `with_shared` | boolean | No | Include shared projects (requires group_id). |

**Action `search`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `archived` | boolean | No | Filter by archive status. true=archived only, false=active only. |
| `order_by` | string | No | Sort field for results. |
| `page` | integer | No | Page number |
| `q` | string | No | Global search query. Searches project names, paths, descriptions. |
| `sort` | string | No | Sort direction: asc or desc. |
| `visibility` | string | No | Filter by visibility: public, internal, or private. |
| `with_programming_language` | string | No | Filter by programming language (e.g., "javascript", "python"). |

#### Example

```json
{
  "action": "search",
  "per_page": 10
}
```

---

### browse_namespaces [tier: Free]

Explore GitLab groups and user namespaces. Actions: list (discover available namespaces), get (retrieve details with storage stats), verify (check if path exists). Related: manage_namespace to create/update/delete groups.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `list` | Free | Browse namespaces with optional filtering |
| `get` | Free | Retrieve namespace details |
| `verify` | Free | Check if namespace exists |

#### Parameters

**Action `get`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `namespace_id` | string | Yes | Namespace ID or path. |

**Action `list`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `min_access_level` | number | No | Minimum access level: 10=Guest, 20=Reporter, 30=Developer, 40=Maintainer, 50=Owner. |
| `owned_only` | boolean | No | Show only namespaces you own. |
| `page` | integer | No | Page number |
| `search` | string | No | Search namespaces by name/path. |
| `top_level_only` | boolean | No | Show only root-level namespaces. |
| `with_statistics` | boolean | No | Include storage/count statistics. |

**Action `verify`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `namespace_id` | string | Yes | Namespace ID or path. |

#### Example

```json
{
  "action": "list",
  "per_page": 10
}
```

---

### browse_commits [tier: Free]

Explore repository commit history and diffs. Actions: list (browse commits with filters), get (retrieve commit metadata and stats), diff (view code changes, or only the changed lines matching line_patterns), comments (read the comments on one commit). Related: browse_refs for branch/tag info.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `list` | Free | Browse commit history |
| `get` | Free | Retrieve commit details |
| `diff` | Free | Get code changes in a commit |
| `comments` | Free | List the comments on a commit, oldest first; an empty list means the requested page has none |

#### Parameters

**Common** (all actions):

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `project_id` | string | Yes | Project ID or URL-encoded path. |

**Action `comments`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `sha` | string | Yes | Commit SHA. Can be full SHA, short hash, or ref name. |
| `page` | integer | No | Page number |

**Action `diff`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `sha` | string | Yes | Commit SHA. Can be full SHA, short hash, or ref name. |
| `context` | integer | No | Diff lines before and after each match, within its hunk (default: 1, max: 5); needs line_patterns |
| `line_patterns` | string[] | No | RE2 patterns (up to 8, 512 chars each); inline flags such as (?i). A line matches when any pattern does. Returns only the matching diff lines per file, with old_line/new_line for a positioned MR comment, instead of the full diffs |
| `max_matches` | integer | No | Matches to return (default: 200, max: 1000); match_count still counts all. Needs line_patterns |
| `page` | integer | No | Page number |
| `side` | string | No | Changed lines to match with line_patterns (default: added) |
| `unidiff` | boolean | No | Return unified diff format. |

**Action `get`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `sha` | string | Yes | Commit SHA. Can be full SHA, short hash, or ref name. |
| `stats` | boolean | No | Include file change statistics. |

**Action `list`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `all` | boolean | No | Include commits from all branches. |
| `author` | string | No | Filter by author name or email. |
| `first_parent` | boolean | No | Follow only first parent (linear history). |
| `order` | string | No | Commit ordering: default or topo. |
| `page` | integer | No | Page number |
| `path` | string | No | Filter commits affecting this file/directory path. |
| `ref_name` | string | No | Branch/tag name. Defaults to default branch. |
| `since` | string | No | Start date filter (ISO 8601 format). |
| `trailers` | boolean | No | Include Git trailers (Signed-off-by, etc.). |
| `until` | string | No | End date filter (ISO 8601 format). |
| `with_stats` | boolean | No | Include stats for each commit. |

#### Example

```json
{
  "action": "list",
  "project_id": "my-group/my-project",
  "per_page": 10
}
```

---

### browse_events [tier: Free]

Track GitLab activity and events. Actions: user (your activity across all projects, or another user's visible contributions with user_id), project (specific project activity feed). Filter by date range, action type, or target type.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `user` | Free | Show your activity across all projects, or the visible contributions of another user |
| `project` | Free | Show specific project activity |

#### Parameters

**Common** (all actions):

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `after` | string | No | Show events after this date (YYYY-MM-DD). |
| `before` | string | No | Show events before this date (YYYY-MM-DD). |
| `event_action` | string | No | Filter by event action. |
| `page` | integer | No | Page number |
| `sort` | string | No | Sort order: asc=oldest first, desc=newest first. |
| `target_type` | string | No | Filter by target type. |

**Action `project`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `project_id` | string | Yes | Project ID. |

**Action `user`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `user_id` | string | No | ID or username of the user whose contribution events to list. Omit for your own events. Only events in projects you can see are returned. |

#### Example

```json
{
  "action": "user",
  "per_page": 10
}
```

---

### manage_project [tier: Free]

Create, update, or manage GitLab projects. Actions: create (new project with settings, blank or from a built-in or custom project template, reporting whether the template import is still running), fork (copy existing project), update (modify settings, including GitLab Duo settings such as automatic Duo code review; any Duo setting GitLab could not apply is listed in not_applied with what it requires), delete (remove permanently), restore (recover a soft-deleted project before purge), archive/unarchive (toggle read-only), transfer (move to different namespace). Related: browse_projects for discovery, including include_deleted to find restorable projects.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `create` | Free | Create a new project, blank or from a built-in or custom project template. A project from a template is filled in the background: the result reports provisioning.state importing, ready or failed, and browse_projects get shows import_status until the import finishes. |
| `fork` | Free | Fork an existing project |
| `update` | Free | Update project settings |
| `delete` | Free | Delete a project permanently |
| `archive` | Free | Archive a project (read-only mode) |
| `unarchive` | Free | Unarchive a project (restore from archive) |
| `transfer` | Free | Transfer project to a different namespace |
| `restore` | Free | Restore a soft-deleted project within its deletion cooldown window (default 7 days). Fails once the project has been purged. On GitLab Free needs 18.0+. Requires project Owner or instance Administrator. |

#### Parameters

**Action `archive`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `project_id` | string | Yes | Project ID or URL-encoded path. |

**Action `create`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `name` | string | Yes | Project name. |
| `description` | string | No | Project description. |
| `initialize_with_readme` | boolean | No | Create initial README.md file. Not combined with a template. |
| `issues_enabled` | boolean | No | Enable issue tracking. |
| `jobs_enabled` | boolean | No | Enable CI/CD jobs. |
| `lfs_enabled` | boolean | No | Enable Git LFS. |
| `merge_requests_enabled` | boolean | No | Enable merge requests. |
| `namespace` | string | No | Target namespace path. Omit for current user namespace. |
| `only_allow_merge_if_all_discussions_are_resolved` | boolean | No | Require resolved discussions for merge. |
| `only_allow_merge_if_pipeline_succeeds` | boolean | No | Require passing pipelines for merge. |
| `path` | string | No | Project path in URLs. Defaults to the name lowercased with other characters replaced by hyphens. |
| `request_access_enabled` | boolean | No | Allow access requests. |
| `snippets_enabled` | boolean | No | Enable code snippets. |
| `template_group_id` | integer | No | Premium+: ID of the group holding the group-level custom template projects. Needs template_project_id; the new project must be inside the parent of that group. |
| `template_name` | string | No | Built-in project template to create the project from, such as 'rails', 'express' or 'hugo'. Not combined with template_project_id. |
| `template_project_id` | integer | No | Premium+: ID of the custom project template (an instance-level template, or a group-level one with template_group_id) to create the project from. |
| `visibility` | string | No | Project visibility level. |
| `wiki_enabled` | boolean | No | Enable project wiki. |

**Action `delete`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `project_id` | string | Yes | Project ID or URL-encoded path. |

**Action `fork`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `project_id` | string | Yes | Source project to fork. Numeric ID or URL-encoded path. |
| `fork_name` | string | No | New name for forked project (maps to API 'name' parameter). |
| `fork_path` | string | No | New path for forked project (maps to API 'path' parameter). |
| `issues_enabled` | boolean | No | Enable issue tracking. |
| `jobs_enabled` | boolean | No | Enable CI/CD jobs. |
| `lfs_enabled` | boolean | No | Enable Git LFS. |
| `merge_requests_enabled` | boolean | No | Enable merge requests. |
| `namespace` | string | No | Target namespace path. Omit for current user namespace. |
| `namespace_path` | string | No | Target namespace path for fork. |
| `only_allow_merge_if_all_discussions_are_resolved` | boolean | No | Require resolved discussions for merge. |
| `only_allow_merge_if_pipeline_succeeds` | boolean | No | Require passing pipelines for merge. |
| `request_access_enabled` | boolean | No | Allow access requests. |
| `snippets_enabled` | boolean | No | Enable code snippets. |
| `wiki_enabled` | boolean | No | Enable project wiki. |

**Action `restore`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `project_id` | string | Yes | Project ID or URL-encoded path of the project to restore. |

**Action `transfer`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `namespace` | string | Yes | Target namespace ID or path to transfer to. |
| `project_id` | string | Yes | Project ID or URL-encoded path. |

**Action `unarchive`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `project_id` | string | Yes | Project ID or URL-encoded path. |

**Action `update`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `project_id` | string | Yes | Project ID or URL-encoded path. |
| `auto_duo_code_review_enabled` | boolean | No | Premium+: run GitLab Duo code review automatically on every merge request. Needs a Duo Enterprise add-on or Duo Agent Platform code review. |
| `default_branch` | string | No | Set default branch name. |
| `description` | string | No | New project description. |
| `duo_dependency_bump_breaking_changes_enabled` | boolean | No | Ultimate: let GitLab Duo resolve breaking changes introduced by dependency version bumps. |
| `duo_remote_flows_enabled` | boolean | No | Premium+: allow GitLab Duo Agent Platform flows to run in this project. |
| `duo_sast_fp_detection_enabled` | boolean | No | Ultimate: let GitLab Duo flag likely false positives in SAST findings. |
| `duo_sast_vr_workflow_enabled` | boolean | No | Ultimate: let GitLab Duo run the SAST vulnerability resolution workflow. |
| `duo_secret_detection_fp_enabled` | boolean | No | Ultimate: let GitLab Duo flag likely false positives in secret detection findings. |
| `issues_enabled` | boolean | No | Enable issue tracking. |
| `issues_template` | string | No | Premium+: default description template for new issues. |
| `jobs_enabled` | boolean | No | Enable CI/CD jobs. |
| `lfs_enabled` | boolean | No | Enable Git LFS. |
| `merge_pipelines_enabled` | boolean | No | Premium+: enable merged results pipelines. |
| `merge_requests_enabled` | boolean | No | Enable merge requests. |
| `merge_requests_template` | string | No | Premium+: default description template for new merge requests. |
| `merge_trains_enabled` | boolean | No | Premium+: enable merge trains (requires merge_pipelines_enabled). |
| `name` | string | No | New project name. |
| `only_allow_merge_if_all_discussions_are_resolved` | boolean | No | Require resolved discussions for merge. |
| `only_allow_merge_if_all_status_checks_passed` | boolean | No | Ultimate: block merge until all external status checks pass. |
| `only_allow_merge_if_pipeline_succeeds` | boolean | No | Require passing pipelines for merge. |
| `request_access_enabled` | boolean | No | Allow access requests. |
| `requirements_access_level` | string | No | Ultimate: requirements management access level. |
| `snippets_enabled` | boolean | No | Enable code snippets. |
| `visibility` | string | No | New visibility level. |
| `wiki_enabled` | boolean | No | Enable project wiki. |

#### Example

```json
{
  "action": "create",
  "name": "example_name"
}
```

---

### manage_namespace [tier: Free]

Create, update, or delete GitLab groups/namespaces. Actions: create (new group with visibility/settings), update (modify group settings, including automatic GitLab Duo code review cascading to subgroups and projects; a Duo setting GitLab could not apply is listed in not_applied with what it requires), delete (remove permanently), restore (recover a soft-deleted group before purge; on GitLab Free needs 18.0+). Related: browse_namespaces for discovery.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `create` | Free | Create a new group/namespace |
| `update` | Free | Update group settings |
| `delete` | Free | Delete a group permanently |
| `restore` | Free | Restore a soft-deleted group within its deletion cooldown window. On GitLab Free needs 18.0+. Requires group Owner or instance Administrator. |

#### Parameters

**Action `create`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `name` | string | Yes | Group display name. |
| `path` | string | Yes | Group path for URLs (URL-safe). |
| `visibility` | string | Yes | Group visibility level. |
| `avatar` | string | No | Group avatar URL. |
| `default_branch_protection` | number | No | Branch protection level: 0=none, 1=partial, 2=full. |
| `description` | string | No | Group description. |
| `lfs_enabled` | boolean | No | Enable Git LFS. |
| `membership_lock` | boolean | No | Premium+: prevent members from being added directly to projects in this group. |
| `parent_id` | number | No | Parent group ID for subgroup. |
| `request_access_enabled` | boolean | No | Allow access requests. |
| `wiki_access_level` | string | No | Premium+: group wiki access level. |

**Action `delete`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `group_id` | string | Yes | Group ID or URL-encoded path. |

**Action `restore`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `group_id` | string | Yes | Group ID or URL-encoded path of the group to restore. |

**Action `update`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `group_id` | string | Yes | Group ID or URL-encoded path. |
| `allowed_email_domains_list` | string | No | Premium+: comma-separated email domains allowed for group membership. |
| `auto_duo_code_review_enabled` | boolean | No | Premium+: run GitLab Duo code review automatically on merge requests in this group, cascading to its subgroups and projects. Needs a Duo Enterprise add-on or Duo Agent Platform code review; reported in `not_applied` when GitLab skips it. |
| `default_branch_protection` | number | No | Branch protection level: 0=none, 1=partial, 2=full. |
| `description` | string | No | New group description. |
| `ip_restriction_ranges` | string | No | Premium+: comma-separated CIDR ranges that may access the group. |
| `lfs_enabled` | boolean | No | Enable Git LFS. |
| `membership_lock` | boolean | No | Premium+: prevent members from being added directly to projects in this group. |
| `name` | string | No | New group name. |
| `path` | string | No | New group path (URL-safe). |
| `request_access_enabled` | boolean | No | Allow access requests. |
| `unique_project_download_limit` | number | No | Ultimate: max unique project downloads per user before action is taken. |
| `visibility` | string | No | New visibility level. |
| `wiki_access_level` | string | No | Premium+: group wiki access level. |

#### Example

```json
{
  "action": "create",
  "name": "example_name",
  "path": "path/to/file.txt",
  "visibility": "private"
}
```

---

### browse_files [tier: Free]

Explore project file structure and read source code. Actions: tree (list directory contents with recursive depth control), content (read file at specific ref/branch; UTF-8 text or base64 for binary data, with encoding, byte size and the last_commit_id an edit can pass back; start_line/end_line read only a line range of a text file), download_attachment (get uploaded file by secret+filename). Related: manage_files to create/update files.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `tree` | Free | List files and folders in a directory |
| `content` | Free | Read file contents as UTF-8 text or base64 binary, with encoding, byte size and the file version (last_commit_id, blob_id, content_sha256); start_line/end_line read only a line range of a text file |
| `download_attachment` | Free | Download a file attachment from issues/MRs |

#### Parameters

**Common** (all actions):

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `project_id` | string | Yes | Project ID or URL-encoded path |

**Action `content`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `file_path` | string | Yes | Path to the file to read |
| `end_line` | integer | No | Last line to read (1-based, inclusive, not before start_line); alone it reads from line 1 |
| `ref` | string | No | Branch, tag, or commit SHA |
| `start_line` | integer | No | First line to read (1-based); with end_line or alone, reads only that range of a UTF-8 text file. At most 2000 lines and 64 KiB are returned per call; continue from next_line |

**Action `download_attachment`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `filename` | string | Yes | Original filename of the attachment. |
| `secret` | string | Yes | Security token from the attachment URL. |

**Action `tree`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `page` | integer | No | Page number |
| `path` | string | No | Directory path to list |
| `recursive` | boolean | No | Include nested directories |
| `ref` | string | No | Branch, tag, or commit SHA |

#### Example

```json
{
  "action": "tree",
  "project_id": "my-group/my-project",
  "per_page": 10
}
```

---

### manage_files [tier: Free]

Create, update, or upload repository files. Actions: single (create/update one file with commit message), batch (atomic multi-file commit of full contents; a new branch can start from a commit or the fork parent), edit (change exact fragments of an existing text file without resending it; dry_run previews the diff, a file changed since it was read is refused), patch (exact-fragment edits of several existing text files in one commit; nothing is written unless every edit applies), upload (add attachment returning markdown link). Related: browse_files to read existing files.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `single` | Free | Create or update a single file |
| `batch` | Free | Commit multiple files atomically |
| `edit` | Free | Edit an existing text file in place by replacing exact fragments; returns the unified diff and the new last_commit_id |
| `patch` | Free | Edit several existing text files by exact fragments in one commit; every edit is checked before anything is written, so one invalid edit or changed file commits nothing |
| `upload` | Free | Upload a file as markdown attachment |

#### Parameters

**Common** (all actions):

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `project_id` | string | Yes | Project ID or URL-encoded path |

**Action `batch`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `branch` | string | Yes | Target branch name |
| `commit_message` | string | Yes | Commit message |
| `files` | object[] | Yes | Files to commit (at least one required) |
| `author_email` | string | No | Commit author email |
| `author_name` | string | No | Commit author name |
| `overwrite` | boolean | No | If true, automatically detect which files exist and update them, create others (requires pre-check for each file via GET requests). If false or omitted, only create new files (fails if any file exists). Use true when batch includes mix of new and existing files. Note: Non-404 errors during any pre-check will fail the entire batch. |
| `start_branch` | string | No | Branch to start a new branch from; mutually exclusive with start_sha |
| `start_project` | string | No | Project this one was forked from, to start a new branch from its start_branch or start_sha (ID or path) |
| `start_sha` | string | No | Commit SHA to start a new branch from; mutually exclusive with start_branch |

**Action `edit`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `branch` | string | Yes | Target branch name |
| `commit_message` | string | Yes | Commit message |
| `edits` | object[] | Yes | 1 to 50 replacements, each located in the original file; overlapping edits are refused |
| `file_path` | string | Yes | Path to the existing file |
| `author_email` | string | No | Commit author email |
| `author_name` | string | No | Commit author name |
| `dry_run` | boolean | No | Return the diff without committing |
| `expected_last_commit_id` | string | No | last_commit_id the file was read at (browse_files content returns it); the edit is refused if the file changed since |
| `start_branch` | string | No | Branch to start the target branch from when it does not exist yet |

**Action `patch`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `branch` | string | Yes | Target branch name |
| `commit_message` | string | Yes | Commit message |
| `files` | object[] | Yes | 1 to 20 files, each listed once |
| `author_email` | string | No | Commit author email |
| `author_name` | string | No | Commit author name |
| `dry_run` | boolean | No | Return the diffs without committing; their total size is bounded |
| `start_branch` | string | No | Branch to start the target branch from when it does not exist yet |

**Action `single`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `branch` | string | Yes | Target branch name |
| `commit_message` | string | Yes | Commit message |
| `content` | string | Yes | File content (text or base64 encoded) |
| `file_path` | string | Yes | Path to the file |
| `author_email` | string | No | Commit author email |
| `author_name` | string | No | Commit author name |
| `encoding` | string | No | Content encoding (default: text) |
| `execute_filemode` | boolean | No | Set executable permission |
| `last_commit_id` | string | No | Last known commit ID for conflict detection |
| `overwrite` | boolean | No | If true, automatically update existing file or create new one (requires pre-check via GET request). If false or omitted, only create new file (fails if file exists). Use true when unsure if file exists. Note: Non-404 errors (403, 500, etc.) during pre-check will fail the operation. |
| `start_branch` | string | No | Base branch to start from |

**Action `upload`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `file` | string | Yes | Base64 encoded file content |
| `filename` | string | Yes | Name of the file |

#### Example

```json
{
  "action": "single",
  "project_id": "my-group/my-project",
  "file_path": "path/to/file.txt",
  "content": "File content here",
  "commit_message": "example_commit_message",
  "branch": "main"
}
```

---

### browse_releases [tier: Free]

View project releases and asset download links. Actions: list (releases sorted by date), get (release details by tag name), assets (download link list for release). Related: manage_release to create/publish.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `list` | Free | List all releases for a project, sorted by release date |
| `get` | Free | Get a specific release by its tag name |
| `assets` | Free | List all asset links for a specific release |

#### Parameters

**Common** (all actions):

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `project_id` | string | Yes | Project ID or URL-encoded path (e.g., 'my-group/my-project') |

**Action `assets`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `tag_name` | string | Yes | The Git tag associated with the release (e.g., 'v1.0.0') |
| `page` | integer | No | Page number |
| `per_page` | integer | No | Number of items per page (max 100) |

**Action `get`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `tag_name` | string | Yes | The Git tag associated with the release (e.g., 'v1.0.0') |
| `include_html_description` | boolean | No | Include HTML-rendered description in response |

**Action `list`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `include_html_description` | boolean | No | Include HTML-rendered description in response |
| `order_by` | string | No | Sort releases by field (default: released_at) |
| `page` | integer | No | Page number |
| `per_page` | integer | No | Number of items per page (max 100) |
| `sort` | string | No | Sort direction (default: desc) |

#### Example

```json
{
  "action": "list",
  "project_id": "my-group/my-project"
}
```

---

### manage_release [tier: Free]

Create, update, or delete project releases with asset management. Actions: create (release from tag with notes/assets), update (modify metadata), delete (remove release, tag preserved), create_link (add asset URL), delete_link (remove asset). Related: browse_releases for discovery.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `create` | Free | Create a new release for an existing or new tag |
| `update` | Free | Update an existing release |
| `delete` | Free | Delete a release (preserves the Git tag) |
| `create_link` | Free | Add an asset link to an existing release |
| `delete_link` | Free | Remove an asset link from a release |

#### Parameters

**Common** (all actions):

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `project_id` | string | Yes | Project ID or URL-encoded path (e.g., 'my-group/my-project') |
| `tag_name` | string | Yes | The Git tag associated with the release (e.g., 'v1.0.0') |

**Action `create`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `assets` | object | No | Release assets configuration |
| `description` | string | No | Release description (supports Markdown) |
| `milestones` | string[] | No | Array of milestone titles to associate with the release |
| `name` | string | No | The release title/name |
| `ref` | string | No | Branch/commit SHA to create tag from (if tag does not exist) |
| `released_at` | string | No | Release date/time in ISO 8601 format (e.g., '2024-01-15T12:00:00Z') |
| `tag_message` | string | No | Annotation message for the tag (creates annotated tag) |

**Action `create_link`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `name` | string | Yes | Display name for the asset link (must be unique per release) |
| `url` | string | Yes | URL of the asset (must be unique per release) |
| `direct_asset_path` | string | No | Path for direct asset download (e.g., '/binaries/linux-amd64') |
| `link_type` | string | No | Type of asset link (default: other) |

**Action `delete_link`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `link_id` | string | Yes | The ID of the asset link to delete |

**Action `update`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `description` | string | No | Release description (supports Markdown) |
| `milestones` | string[] | No | Array of milestone titles to associate with the release |
| `name` | string | No | The release title/name |
| `released_at` | string | No | Release date/time in ISO 8601 format (e.g., '2024-01-15T12:00:00Z') |

#### Example

```json
{
  "action": "create",
  "project_id": "my-group/my-project",
  "tag_name": "example_tag_name"
}
```

---

### browse_refs [tier: Free]

Inspect branches, tags, and their protection rules. Actions: list_branches, get_branch, list_tags, get_tag, list_protected_branches, get_protected_branch, list_protected_tags (protection details and access levels). Related: manage_ref to create/delete/protect, browse_commits for commit history.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `list_branches` | Free | List all repository branches with optional search |
| `get_branch` | Free | Get details of a specific branch |
| `list_tags` | Free | List all repository tags |
| `get_tag` | Free | Get details of a specific tag |
| `list_protected_branches` | Free | List all protected branches with their protection rules |
| `get_protected_branch` | Free | Get protection rules for a specific branch |
| `list_protected_tags` | Free | List all protected tags with their protection rules |

#### Parameters

**Common** (all actions):

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `project_id` | string | Yes | Project ID or URL-encoded path (e.g., 'my-group/my-project') |

**Action `get_branch`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `branch` | string | Yes | Branch name (URL-encoded if contains slashes) |

**Action `get_protected_branch`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `name` | string | Yes | Branch name or wildcard pattern (e.g., 'main', 'release-*') |

**Action `get_tag`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `tag_name` | string | Yes | Tag name (URL-encoded if contains special characters) |

**Action `list_branches`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `page` | integer | No | Page number |
| `per_page` | integer | No | Number of items per page (max 100) |
| `regex` | string | No | Filter branches by regex pattern |
| `search` | string | No | Filter branches by name (supports wildcards) |

**Action `list_protected_branches`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `page` | integer | No | Page number |
| `per_page` | integer | No | Number of items per page (max 100) |
| `search` | string | No | Filter protected branches by name |

**Action `list_protected_tags`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `page` | integer | No | Page number |
| `per_page` | integer | No | Number of items per page (max 100) |

**Action `list_tags`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `order_by` | string | No | Sort by field (default: updated) |
| `page` | integer | No | Page number |
| `per_page` | integer | No | Number of items per page (max 100) |
| `search` | string | No | Filter tags by name (supports wildcards) |
| `sort` | string | No | Sort direction (default: desc) |

#### Example

```json
{
  "action": "list_branches",
  "project_id": "my-group/my-project"
}
```

---

### manage_ref [tier: Free]

Create, delete, and protect branches and tags. Actions: create_branch (from ref), delete_branch, protect_branch (set allowed roles), unprotect_branch, update_branch_protection, create_tag (annotated or lightweight), delete_tag, protect_tag, unprotect_tag. Related: browse_refs for inspection.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `create_branch` | Free | Create a new branch from an existing ref |
| `delete_branch` | Free | Delete a branch from the repository |
| `protect_branch` | Free | Add protection rules to a branch or pattern |
| `unprotect_branch` | Free | Remove protection from a branch |
| `update_branch_protection` | Free | Update protection rules for a branch |
| `create_tag` | Free | Create a new tag in the repository |
| `delete_tag` | Free | Delete a tag from the repository |
| `protect_tag` | Free | Add protection rules to a tag pattern (all tiers) |
| `unprotect_tag` | Free | Remove protection from a tag pattern (all tiers) |

#### Parameters

**Common** (all actions):

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `project_id` | string | Yes | Project ID or URL-encoded path (e.g., 'my-group/my-project') |

**Action `create_branch`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `branch` | string | Yes | Name for the new branch |
| `ref` | string | Yes | Source branch name, tag, or commit SHA to create from |

**Action `create_tag`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `ref` | string | Yes | Source branch name or commit SHA to create tag from |
| `tag_name` | string | Yes | Name for the new tag (e.g., 'v1.0.0') |
| `message` | string | No | Annotation message (creates annotated tag if provided) |

**Action `delete_branch`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `branch` | string | Yes | Branch name to delete |

**Action `delete_tag`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `tag_name` | string | Yes | Tag name to delete |

**Action `protect_branch`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `name` | string | Yes | Branch name or wildcard pattern (e.g., 'main', 'release-*') |
| `allow_force_push` | boolean | No | Allow force push to protected branch (default: false) |
| `allowed_to_merge` | object[] | No | Merge access list (EE): role access_level entries work on Free; user_id/group_id entries require Premium or Ultimate. Unapplied entries are reported in not_applied. |
| `allowed_to_push` | object[] | No | Push access list (EE): role access_level entries work on Free; user_id/group_id entries require Premium or Ultimate. Unapplied entries are reported in not_applied. |
| `allowed_to_unprotect` | object[] | No | Unprotect access list (EE): role access_level entries work on Free; user_id/group_id entries require Premium or Ultimate. Unapplied entries are reported in not_applied. |
| `code_owner_approval_required` | boolean | No | Require code owner approval (Premium feature) |
| `merge_access_level` | integer | No | Who can merge (default: 40=Maintainers) |
| `push_access_level` | integer | No | Who can push (default: 40=Maintainers) |
| `unprotect_access_level` | integer | No | Who can unprotect (EE; default: 40=Maintainers). If GitLab does not apply this setting, the result names it in not_applied. |

**Action `protect_tag`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `name` | string | Yes | Tag name or wildcard pattern (e.g., 'v*', 'release-*') |
| `allowed_to_create` | object[] | No | Create access list (EE): role access_level entries work on Free; user_id/group_id entries require Premium or Ultimate. Unapplied entries are reported in not_applied. |
| `create_access_level` | integer | No | Who can create matching tags (default: 40=Maintainers) |

**Action `unprotect_branch`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `name` | string | Yes | Branch name or wildcard pattern to unprotect |

**Action `unprotect_tag`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `name` | string | Yes | Tag name or wildcard pattern to unprotect |

**Action `update_branch_protection`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `name` | string | Yes | Branch name or wildcard pattern |
| `allow_force_push` | boolean | No | Allow force push to protected branch |
| `allowed_to_merge` | object[] | No | Merge access list (EE): role access_level entries work on Free; user_id/group_id entries require Premium or Ultimate. Unapplied entries are reported in not_applied. |
| `allowed_to_push` | object[] | No | Push access list (EE): role access_level entries work on Free; user_id/group_id entries require Premium or Ultimate. Unapplied entries are reported in not_applied. |
| `allowed_to_unprotect` | object[] | No | Unprotect access list (EE): role access_level entries work on Free; user_id/group_id entries require Premium or Ultimate. Unapplied entries are reported in not_applied. |
| `code_owner_approval_required` | boolean | No | Require code owner approval (Premium feature) |

#### Example

```json
{
  "action": "create_branch",
  "project_id": "my-group/my-project",
  "branch": "main",
  "ref": "main"
}
```

---

## Collaboration

### browse_users [tier: Free]

Find GitLab users with smart pattern detection. Actions: search (find users by name/email/username with transliteration support), get (retrieve specific user by ID). Related: browse_members for project/group membership.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `search` | Free | Search users with smart pattern detection |
| `get` | Free | Get a specific user by ID |

#### Parameters

**Action `get`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `user_id` | string | Yes | User ID to retrieve. |

**Action `search`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `active` | boolean | No | Filter for active (true) or inactive (false) users. |
| `blocked` | boolean | No | Filter for blocked users. |
| `created_after` | string | No | Filter users created after this date (ISO 8601). |
| `created_before` | string | No | Filter users created before this date (ISO 8601). |
| `exclude_active` | boolean | No | Exclude active users. |
| `exclude_external` | boolean | No | Exclude external users. |
| `exclude_humans` | boolean | No | Exclude human users. |
| `exclude_internal` | boolean | No | Exclude internal system users. |
| `external` | boolean | No | Filter for external users with limited access. |
| `humans` | boolean | No | Filter for human users only (exclude bots). |
| `page` | integer | No | Page number |
| `public_email` | string | No | Find user by exact public email address. |
| `search` | string | No | Partial text search across name, username, and email. |
| `smart_search` | boolean | No | Enable smart search with auto-detection and transliteration. Auto-enabled for search parameter. |
| `username` | string | No | Exact username to search for. Case-sensitive. |
| `without_project_bots` | boolean | No | Exclude project bot users. |

#### Example

```json
{
  "action": "search",
  "per_page": 10
}
```

---

### browse_todos [tier: Free]

View your GitLab todo queue (notifications requiring action). Actions: list (filter by state, action type, target type). Todos are auto-created for assignments, mentions, reviews, and pipeline failures. Related: manage_todos to mark done/restore.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `list` | Free | List your pending and completed todos |

#### Parameters

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `author_id` | number | No | Filter by author ID. |
| `group_id` | number | No | Filter by group ID. |
| `page` | integer | No | Page number |
| `project_id` | number | No | Filter by project ID. |
| `state` | string | No | Filter todos by state: pending=active, done=completed. |
| `todo_action` | string | No | Filter by action type. |
| `type` | string | No | Filter by target type. |

#### Example

```json
{
  "action": "list",
  "per_page": 10
}
```

---

### manage_todos [tier: Free]

Manage your GitLab todo queue. Actions: mark_done (complete a single todo), mark_all_done (clear entire queue), restore (undo completion). Related: browse_todos to view your todo list.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `mark_done` | Free | Mark a single todo as done |
| `mark_all_done` | Free | Mark all todos as done (clears entire queue) |
| `restore` | Free | Restore a completed todo to pending state |

#### Parameters

**Action `mark_done`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `id` | integer | Yes | Todo ID to mark as done |

**Action `restore`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `id` | integer | Yes | Todo ID to restore |

#### Example

```json
{
  "action": "mark_done",
  "id": "123"
}
```

---

### browse_merge_requests [tier: Premium*]

Find and inspect merge requests. Actions: list (filter by state/author/reviewer/labels/branch), get (MR details by IID or source branch; include adds MR-scoped commit and pipeline pages and a review summary of reviewer states, approvals and discussion counts, each marked when it could not be read), closing_issues (one page of native issues that close on merge), diffs (file-level changes with inline suggestions), conflicts (GitLab's conflict status and the conflicting files' marker regions of an MR that cannot merge; read-only), compare (diff between any two refs); diffs and compare take line_patterns to return only matching changed lines with positions for comments, versions (list diff versions from pushes), version (get specific version with diffs). Related: manage_merge_request to create/update/merge.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `list` | Free | List merge requests with filtering |
| `get` | Free | Get single MR by IID or branch name |
| `closing_issues` | Free | Read one page of visible issues GitLab would close on merge; does not close issues |
| `diffs` | Free | Get file changes/diffs for an MR |
| `conflicts` | Free | Read why an MR cannot merge: GitLab's conflict status and, for each conflicting file, its paths and the regions between conflict markers; reads only, never resolves |
| `compare` | Free | Compare two branches or commits |
| `versions` | Free | List all diff versions of an MR (each push creates a version) |
| `version` | Free | Get specific MR diff version with file changes |

#### Parameters

**Action `closing_issues`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `merge_request_iid` | string | Yes | Internal MR ID unique to project |
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `project_id` | string | Yes | Project ID or URL-encoded path |
| `page` | integer | No | Page number |

**Action `compare`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `from` | string | Yes | Source reference: branch name or commit SHA |
| `project_id` | string | Yes | Project ID or URL-encoded path |
| `to` | string | Yes | Target reference: branch name or commit SHA |
| `context` | integer | No | Diff lines before and after each match, within its hunk (default: 1, max: 5); needs line_patterns |
| `line_patterns` | string[] | No | RE2 patterns (up to 8, 512 chars each); inline flags such as (?i). A line matches when any pattern does. Returns only the matching diff lines per file, with old_line/new_line for a positioned MR comment, instead of the full diffs |
| `max_matches` | integer | No | Matches to return (default: 200, max: 1000); match_count still counts all. Needs line_patterns |
| `side` | string | No | Changed lines to match with line_patterns (default: added) |
| `straight` | boolean | No | true=straight diff, false=three-way diff from common ancestor |

**Action `conflicts`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `merge_request_iid` | string | Yes | Internal MR ID unique to project |
| `project_id` | string | Yes | Project ID or URL-encoded path |
| `context_lines` | integer | No | Unchanged lines shown around each conflict region (default: 3) |
| `file_path` | string | No | Return only the conflicting file with this source or target path |

**Action `diffs`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `merge_request_iid` | string | Yes | Internal MR ID unique to project |
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `project_id` | string | Yes | Project ID or URL-encoded path |
| `context` | integer | No | Diff lines before and after each match, within its hunk (default: 1, max: 5); needs line_patterns |
| `exclude_generated` | boolean | No | Exclude build output and minified files: dist/**, **/*.min.js, **/*.map, etc. (default: false) |
| `exclude_lockfiles` | boolean | No | Exclude common lock files: yarn.lock, package-lock.json, Cargo.lock, etc. (default: false) |
| `exclude_patterns` | string[] | No | Custom glob patterns to exclude (e.g., ['vendor/**', '*.generated.ts']) |
| `include_diverged_commits_count` | boolean | No | Include count of commits the source branch is behind target |
| `include_rebase_in_progress` | boolean | No | Check if MR is currently being rebased |
| `line_patterns` | string[] | No | RE2 patterns (up to 8, 512 chars each); inline flags such as (?i). A line matches when any pattern does. Returns only the matching diff lines per file, with old_line/new_line for a positioned MR comment, instead of the full diffs |
| `max_matches` | integer | No | Matches to return (default: 200, max: 1000); match_count still counts all. Needs line_patterns |
| `page` | integer | No | Page number |
| `side` | string | No | Changed lines to match with line_patterns (default: added) |

**Action `get`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `project_id` | string | Yes | Project ID or URL-encoded path |
| `branch_name` | string | No | Find MR by its source branch name |
| `commits_page` | integer | No | Page of commits to return (default: 1); needs 'commits' in include |
| `commits_per_page` | integer | No | Number of commits per page (default: 20, max: 100); needs 'commits' in include |
| `include` | string[] | No | Facets returned under 'facets' besides the MR: commits (a page of the MR's own commits), pipelines (a page of the MR's pipelines, each with its project), review (reviewers with their review state, approvals, resolvable and resolved discussion counts). Default: the MR only. |
| `include_diverged_commits_count` | boolean | No | Include count of commits the source branch is behind target |
| `include_rebase_in_progress` | boolean | No | Check if MR is currently being rebased |
| `merge_request_iid` | string | No | Internal MR ID. Required unless branch_name provided. |
| `pipelines_page` | integer | No | Page of pipelines to return (default: 1); needs 'pipelines' in include |
| `pipelines_per_page` | integer | No | Number of pipelines per page (default: 20, max: 100); needs 'pipelines' in include |

**Action `list`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `approved_by_ids` | string[] | No | Filter MRs approved by user IDs |
| `approved_by_usernames` | string[] | No | Filter MRs approved by usernames |
| `assignee_id` | number | No | Filter by assignee's user ID |
| `assignee_username` | string | No | Filter by assignee's username |
| `author_id` | number | No | Filter by author's user ID |
| `author_username` | string | No | Filter by author's username |
| `created_after` | string | No | Filter MRs created after (ISO 8601) |
| `created_before` | string | No | Filter MRs created before (ISO 8601) |
| `deployed_after` | string | No | Filter MRs deployed after |
| `deployed_before` | string | No | Filter MRs deployed before |
| `environment` | string | No | Filter by deployment environment |
| `group_id` | string | No | Group ID or path: lists the merge requests of the group's projects and its subgroups'. Not combined with project_id. |
| `in` | string | No | Search scope |
| `labels` | string \| string[] | No | Filter by labels |
| `milestone` | string | No | Filter by milestone title. Use "None" or "Any". |
| `my_reaction_emoji` | string | No | Filter MRs you've reacted to |
| `not` | object | No | Exclusion filters |
| `order_by` | string | No | Sort field |
| `page` | integer | No | Page number |
| `project_id` | string | No | Project ID or URL-encoded path. Optional for cross-project search. |
| `reviewer_id` | number | No | Filter by reviewer user ID |
| `reviewer_username` | string | No | Filter by reviewer username |
| `scope` | string | No | Filter scope |
| `search` | string | No | Text search in title/description |
| `sort` | string | No | Sort direction |
| `source_branch` | string | No | Filter by source branch |
| `state` | string | No | MR state filter |
| `target_branch` | string | No | Filter by target branch |
| `updated_after` | string | No | Filter MRs modified after (ISO 8601) |
| `updated_before` | string | No | Filter MRs modified before (ISO 8601) |
| `view` | string | No | Response detail level |
| `wip` | string | No | Draft/WIP filter |
| `with_api_entity_associations` | boolean | No | Include extra API associations |
| `with_labels_details` | boolean | No | Return full label objects |
| `with_merge_status_recheck` | boolean | No | Trigger async recheck of merge status |

**Action `version`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `merge_request_iid` | string | Yes | Internal MR ID unique to project |
| `project_id` | string | Yes | Project ID or URL-encoded path |
| `version_id` | string | Yes | Diff version ID from versions list |

**Action `versions`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `merge_request_iid` | string | Yes | Internal MR ID unique to project |
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `project_id` | string | Yes | Project ID or URL-encoded path |
| `page` | integer | No | Page number |

#### Example

```json
{
  "action": "list",
  "per_page": 10
}
```

---

### browse_mr_discussions [tier: Free]

Read discussion threads and draft review notes on merge requests. Actions: list (all threads with resolution status), drafts (unpublished draft notes), draft (single draft details). Related: manage_mr_discussion to comment, manage_draft_notes to create drafts.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `list` | Free | List all discussion threads on an MR |
| `drafts` | Free | List unpublished draft notes on an MR |
| `draft` | Free | Get single draft note details |

#### Parameters

**Common** (all actions):

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `merge_request_iid` | string | Yes | Internal MR ID unique to project |
| `project_id` | string | Yes | Project ID or URL-encoded path |

**Action `draft`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `draft_note_id` | string | Yes | Unique identifier of the draft note |

**Action `list`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `page` | integer | No | Page number |

#### Example

```json
{
  "action": "list",
  "project_id": "my-group/my-project",
  "merge_request_iid": "1",
  "per_page": 10
}
```

---

### manage_merge_request [tier: Premium*]

Create, update, merge, or approve merge requests. Actions: create (new MR from source to target), update (title/description/assignees/reviewers/labels), merge (into target branch), approve/unapprove (review approval), get_approval_state (current approvals). Related: browse_merge_requests for discovery.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `create` | Free | Create a new merge request |
| `update` | Free | Update an existing merge request |
| `merge` | Free | Merge an approved merge request |
| `approve` | Premium | Approve a merge request |
| `unapprove` | Premium | Remove your approval from a merge request |
| `get_approval_state` | Premium | Get current approval status and rules |

#### Parameters

**Common** (all actions):

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `project_id` | string | Yes | Project ID or URL-encoded path |

**Action `approve`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `merge_request_iid` | string | Yes | Internal MR ID unique to project |
| `sha` | string | No | SHA of head commit to approve specific version |

**Action `create`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `source_branch` | string | Yes | Branch containing changes to merge |
| `target_branch` | string | Yes | Branch to merge into |
| `title` | string | Yes | MR title/summary |
| `allow_collaboration` | boolean | No | Let maintainers push to source branch |
| `allow_maintainer_to_push` | boolean | No | Deprecated - use allow_collaboration |
| `assignee_id` | string | No | Single assignee user ID |
| `assignee_ids` | string[] | No | Multiple assignee IDs |
| `description` | string | No | MR description (Markdown) |
| `labels` | string \| string[] | No | Labels to categorize MR |
| `milestone_id` | string | No | Associate MR with milestone |
| `remove_source_branch` | boolean | No | Auto-delete source branch after merge |
| `reviewer_ids` | string[] | No | User IDs for code reviewers |
| `squash` | boolean | No | Combine all commits into one when merging |
| `target_project_id` | string | No | Target project for cross-project MRs |

**Action `get_approval_state`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `merge_request_iid` | string | Yes | Internal MR ID unique to project |

**Action `merge`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `merge_request_iid` | string | Yes | Internal MR ID unique to project |
| `merge_commit_message` | string | No | Custom merge commit message |
| `merge_when_pipeline_succeeds` | boolean | No | Merge when pipeline succeeds |
| `sha` | string | No | Expected head commit SHA; GitLab rejects a different head. When omitted, use the head read from the merge request. |
| `should_remove_source_branch` | boolean | No | Remove source branch after merge |
| `squash` | boolean | No | Combine all commits into one when merging |
| `squash_commit_message` | string | No | Custom squash commit message |

**Action `unapprove`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `merge_request_iid` | string | Yes | Internal MR ID unique to project |

**Action `update`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `merge_request_iid` | string | Yes | Internal MR ID unique to project |
| `add_labels` | string \| string[] | No | Labels to add |
| `allow_collaboration` | boolean | No | Let maintainers push to source branch |
| `allow_maintainer_to_push` | boolean | No | Deprecated - use allow_collaboration |
| `assignee_id` | string | No | Single assignee user ID |
| `assignee_ids` | string[] | No | Multiple assignee IDs |
| `description` | string | No | MR description (Markdown) |
| `discussion_locked` | boolean | No | Lock discussion thread |
| `labels` | string \| string[] | No | Labels to categorize MR |
| `milestone_id` | string | No | Associate MR with milestone |
| `remove_labels` | string \| string[] | No | Labels to remove |
| `remove_source_branch` | boolean | No | Auto-delete source branch after merge |
| `reviewer_ids` | string[] | No | User IDs for code reviewers |
| `squash` | boolean | No | Combine all commits into one when merging |
| `state_event` | string | No | State event: close or reopen |
| `target_branch` | string | No | Branch to merge into |
| `title` | string | No | MR title/summary |

#### Example

```json
{
  "action": "create",
  "project_id": "my-group/my-project",
  "source_branch": "example_source_branch",
  "target_branch": "example_target_branch",
  "title": "Example title"
}
```

---

### manage_mr_discussion [tier: Free]

Post comments, start threads, and suggest code changes on merge requests. Actions: comment (simple note), thread (line-level discussion), reply (to existing thread), update (edit note text), resolve (toggle thread resolution), suggest (code suggestion block), apply_suggestion/apply_suggestions (accept code suggestions), review (up to 20 diff comments plus an optional summary note in one call, checked against the diff at the head you reviewed, then posted one by one as threads; reports the IDs or failure of every comment and leaves your draft notes alone). Related: browse_mr_discussions to read threads, manage_merge_request approve for an approval.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `comment` | Free | Add a comment to an issue or merge request |
| `thread` | Free | Start a new discussion thread on an MR |
| `reply` | Free | Reply to an existing discussion thread |
| `update` | Free | Update an existing note/comment |
| `apply_suggestion` | Free | Apply a single code suggestion from a review |
| `apply_suggestions` | Free | Batch apply multiple code suggestions |
| `resolve` | Free | Resolve or unresolve a discussion thread |
| `suggest` | Free | Create a code suggestion on a diff line |
| `review` | Free | Post several diff comments and an optional summary note on one MR, anchored to the reviewed head |

#### Parameters

**Common** (all actions):

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `project_id` | string | Yes | Project ID or URL-encoded path |

**Action `apply_suggestion`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `merge_request_iid` | string | Yes | Internal MR ID unique to project |
| `suggestion_id` | integer | Yes | ID of the suggestion to apply |
| `commit_message` | string | No | Custom commit message for the apply commit |

**Action `apply_suggestions`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `merge_request_iid` | string | Yes | Internal MR ID unique to project |
| `suggestion_ids` | integer[] | Yes | Array of suggestion IDs to apply |
| `commit_message` | string | No | Custom commit message for the apply commit |

**Action `comment`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `body` | string | Yes | Content/text of the comment |
| `noteable_id` | string | Yes | ID of the noteable object |
| `noteable_type` | string | Yes | Type of noteable: issue or merge_request |
| `confidential` | boolean | No | Confidential note flag |
| `created_at` | string | No | Date time string (ISO 8601) |

**Action `reply`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `body` | string | Yes | Content/text of the reply |
| `discussion_id` | string | Yes | ID of the discussion to reply to |
| `merge_request_iid` | string | Yes | Internal MR ID unique to project |
| `created_at` | string | No | Date time string (ISO 8601) |

**Action `resolve`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `discussion_id` | string | Yes | ID of the discussion thread to resolve/unresolve |
| `merge_request_iid` | string | Yes | Internal MR ID unique to project |
| `resolved` | boolean | Yes | true to resolve, false to unresolve |

**Action `review`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `comments` | object[] | Yes | Diff comments, 1-20; each names new_line, old_line or both for an unchanged line |
| `head_sha` | string | Yes | Head commit the comments were written against (diff_refs.head_sha of the MR); the review is refused when the MR's latest diff version is at another head |
| `merge_request_iid` | string | Yes | Internal MR ID unique to project |
| `summary` | string | No | Summary note posted after all comments |

**Action `suggest`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `lines_above` | integer | Yes | Lines to include above (default: 0) |
| `lines_below` | integer | Yes | Lines to include below (default: 0) |
| `merge_request_iid` | string | Yes | Internal MR ID unique to project |
| `position` | object | Yes | Position in diff for the suggestion (requires base_sha, head_sha, start_sha, new_path, new_line) |
| `suggestion` | string | Yes | The suggested code (raw code, no markdown formatting needed) |
| `comment` | string | No | Optional explanation comment before the suggestion |

**Action `thread`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `body` | string | Yes | Content/text of the thread |
| `merge_request_iid` | string | Yes | Internal MR ID unique to project |
| `commit_id` | string | No | SHA of commit to start discussion on |
| `position` | object | No | Position for diff note |

**Action `update`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `body` | string | Yes | New content/text for the note |
| `merge_request_iid` | string | Yes | Internal MR ID unique to project |
| `note_id` | string | Yes | ID of the note to update |

#### Example

```json
{
  "action": "comment",
  "project_id": "my-group/my-project",
  "noteable_type": "issue",
  "noteable_id": "123",
  "body": "example_body"
}
```

---

### manage_draft_notes [tier: Free]

Create and manage unpublished review comments on merge requests. Actions: create (new draft), update (modify text), publish (make single draft visible), publish_all (submit entire review), delete (discard draft). Related: browse_mr_discussions action 'drafts' to list existing drafts.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `create` | Free | Create a new draft note |
| `update` | Free | Update an existing draft note |
| `publish` | Free | Publish a single draft note |
| `publish_all` | Free | Publish all draft notes at once |
| `delete` | Free | Delete a draft note |

#### Parameters

**Common** (all actions):

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `merge_request_iid` | string | Yes | Internal MR ID unique to project |
| `project_id` | string | Yes | Project ID or URL-encoded path |

**Action `create`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `note` | string | Yes | Content of the draft note |
| `commit_id` | string | No | SHA of commit to start discussion on |
| `in_reply_to_discussion_id` | string | No | Discussion ID to reply to |
| `position` | object | No | Diff line of the draft (GitLab 16.3+); without it the draft is a general comment |

**Action `delete`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `draft_note_id` | string | Yes | ID of the draft note |

**Action `publish`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `draft_note_id` | string | Yes | ID of the draft note |

**Action `update`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `draft_note_id` | string | Yes | ID of the draft note |
| `note` | string | Yes | New content for the draft note |
| `position` | object | No | New diff line of the draft (GitLab 16.3+); without it the draft keeps its current line |

#### Example

```json
{
  "action": "create",
  "project_id": "my-group/my-project",
  "merge_request_iid": "1",
  "note": "example_note"
}
```

---

### browse_members [tier: Free]

View team members and access levels in projects or groups. Actions: list_project, list_group, get_project, get_group (direct members), list_all_project, list_all_group (includes inherited). Levels: Guest(10), Reporter(20), Developer(30), Maintainer(40), Owner(50). Related: manage_member to add/remove, browse_users to find users by name.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `list_project` | Free | List all members of a project |
| `list_group` | Free | List all members of a group |
| `get_project` | Free | Get a specific member of a project |
| `get_group` | Free | Get a specific member of a group |
| `list_all_project` | Free | List all project members including inherited from parent groups |
| `list_all_group` | Free | List all group members including inherited from parent groups |

#### Parameters

**Action `get_group`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `group_id` | string | Yes | Group ID or URL-encoded path |
| `user_id` | string | Yes | User ID of the member |
| `include_inherited` | boolean | No | Include members inherited from parent groups |

**Action `get_project`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `project_id` | string | Yes | Project ID or URL-encoded path |
| `user_id` | string | Yes | User ID of the member |
| `include_inherited` | boolean | No | Include members inherited from parent groups |

**Action `list_all_group`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `group_id` | string | Yes | Group ID or URL-encoded path |
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `page` | integer | No | Page number |
| `query` | string | No | Search members by name or username |
| `state` | string | No | Filter by member state |
| `user_ids` | string[] | No | Filter to specific user IDs |

**Action `list_all_project`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `project_id` | string | Yes | Project ID or URL-encoded path |
| `page` | integer | No | Page number |
| `query` | string | No | Search members by name or username |
| `state` | string | No | Filter by member state |
| `user_ids` | string[] | No | Filter to specific user IDs |

**Action `list_group`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `group_id` | string | Yes | Group ID or URL-encoded path |
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `page` | integer | No | Page number |
| `query` | string | No | Search members by name or username |
| `user_ids` | string[] | No | Filter to specific user IDs |

**Action `list_project`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `project_id` | string | Yes | Project ID or URL-encoded path |
| `page` | integer | No | Page number |
| `query` | string | No | Search members by name or username |
| `user_ids` | string[] | No | Filter to specific user IDs |

#### Example

```json
{
  "action": "list_project",
  "project_id": "my-group/my-project",
  "per_page": 10
}
```

---

### manage_member [tier: Free]

Add, remove, or update access levels for project/group members. Actions: add_to_project, add_to_group (with access level + optional expiry), remove_from_project, remove_from_group, update_project, update_group (change access level). Related: browse_members for current membership.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `add_to_project` | Free | Add a user as member to a project |
| `add_to_group` | Free | Add a user as member to a group |
| `remove_from_project` | Free | Remove a member from a project |
| `remove_from_group` | Free | Remove a member from a group |
| `update_project` | Free | Update access level of a project member |
| `update_group` | Free | Update access level of a group member |

#### Parameters

**Action `add_to_group`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `access_level` | integer | Yes | Access level: 0=No access, 5=Minimal, 10=Guest, 20=Reporter, 30=Developer, 40=Maintainer, 50=Owner |
| `group_id` | string | Yes | Group ID or URL-encoded path |
| `user_id` | string | Yes | User ID or comma-separated user IDs to add |
| `expires_at` | string | No | Membership expiration date in ISO 8601 format (YYYY-MM-DD) |

**Action `add_to_project`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `access_level` | integer | Yes | Access level: 0=No access, 5=Minimal, 10=Guest, 20=Reporter, 30=Developer, 40=Maintainer, 50=Owner |
| `project_id` | string | Yes | Project ID or URL-encoded path |
| `user_id` | string | Yes | User ID or comma-separated user IDs to add |
| `expires_at` | string | No | Membership expiration date in ISO 8601 format (YYYY-MM-DD) |

**Action `remove_from_group`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `group_id` | string | Yes | Group ID or URL-encoded path |
| `user_id` | string | Yes | User ID to remove |
| `skip_subresources` | boolean | No | Skip removing from subgroups and projects |
| `unassign_issuables` | boolean | No | Unassign member from issues and merge requests |

**Action `remove_from_project`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `project_id` | string | Yes | Project ID or URL-encoded path |
| `user_id` | string | Yes | User ID to remove |
| `skip_subresources` | boolean | No | Skip removing from subprojects and forks |
| `unassign_issuables` | boolean | No | Unassign member from issues and merge requests |

**Action `update_group`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `access_level` | integer | Yes | Access level: 0=No access, 5=Minimal, 10=Guest, 20=Reporter, 30=Developer, 40=Maintainer, 50=Owner |
| `group_id` | string | Yes | Group ID or URL-encoded path |
| `user_id` | string | Yes | User ID to update |
| `expires_at` | string | No | Membership expiration date in ISO 8601 format (YYYY-MM-DD) |
| `member_role_id` | integer | No | ID of a custom member role (Ultimate only) |

**Action `update_project`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `access_level` | integer | Yes | Access level: 0=No access, 5=Minimal, 10=Guest, 20=Reporter, 30=Developer, 40=Maintainer, 50=Owner |
| `project_id` | string | Yes | Project ID or URL-encoded path |
| `user_id` | string | Yes | User ID to update |
| `expires_at` | string | No | Membership expiration date in ISO 8601 format (YYYY-MM-DD) |

#### Example

```json
{
  "action": "add_to_project",
  "project_id": "my-group/my-project",
  "user_id": "123",
  "access_level": 10
}
```

---

## Planning

### browse_labels [tier: Free]

List and inspect project or group labels. Actions: list (all labels with search filtering), get (single label by ID or name). Related: manage_label to create/update/delete.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `list` | Free | List labels with optional filtering |
| `get` | Free | Get a single label by ID or title |

#### Parameters

**Common** (all actions):

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `namespace` | string | Yes | Namespace path (group or project) |
| `include_ancestor_groups` | boolean | No | Include ancestor groups when listing or getting labels |

**Action `get`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `label_id` | string | Yes | The ID or title of the label |

**Action `list`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `page` | integer | No | Page number |
| `search` | string | No | Keyword to filter labels by |
| `with_counts` | boolean | No | Include issue and merge request counts |

#### Example

```json
{
  "action": "list",
  "namespace": "my-group/my-project",
  "per_page": 10
}
```

---

### manage_label [tier: Free]

Create, update, or delete project/group labels. Actions: create (name + hex color required), update (modify properties), delete (remove permanently). Related: browse_labels for discovery.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `create` | Free | Create a new label |
| `update` | Free | Update an existing label |
| `delete` | Free | Delete a label |

#### Parameters

**Common** (all actions):

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `namespace` | string | Yes | Namespace path (group or project) |

**Action `create`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `color` | string | Yes | The color of the label in 6-digit hex notation with leading '#' (e.g. #FFAABB) or CSS color name |
| `name` | string | Yes | The name of the label |
| `description` | string | No | The description of the label |
| `priority` | number | No | The priority of the label. Must be greater or equal than zero or null to remove the priority. |

**Action `delete`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `label_id` | string | Yes | The ID or title of the label |

**Action `update`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `label_id` | string | Yes | The ID or title of the label |
| `color` | string | No | The color of the label in 6-digit hex notation with leading '#' (e.g. #FFAABB) or CSS color name |
| `description` | string | No | The description of the label |
| `name` | string | No | The name of the label |
| `new_name` | string | No | The new name of the label |
| `priority` | number | No | The priority of the label. Must be greater or equal than zero or null to remove the priority. |

#### Example

```json
{
  "action": "create",
  "namespace": "my-group/my-project",
  "name": "example_name",
  "color": "example_color"
}
```

---

### browse_milestones [tier: Premium*]

Track milestone progress with associated issues and MRs. Actions: list (filter by state/title/search), get (milestone details), issues (items in milestone), merge_requests (MRs targeting milestone), burndown (chart data for sprint tracking). Related: manage_milestone to create/update.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `list` | Free | List milestones with optional filtering |
| `get` | Free | Get a single milestone by ID |
| `issues` | Free | List issues assigned to a milestone |
| `merge_requests` | Free | List merge requests assigned to a milestone |
| `burndown` | Premium | Get burndown chart data for a milestone |

#### Parameters

**Common** (all actions):

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `namespace` | string | Yes | Namespace path (group or project) |

**Action `burndown`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `milestone_id` | string | Yes | The ID of a project or group milestone. Required for 'get', 'issues', 'merge_requests', 'burndown' action(s). |
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `page` | integer | No | Page number |

**Action `get`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `milestone_id` | string | Yes | The ID of a project or group milestone. Required for 'get', 'issues', 'merge_requests', 'burndown' action(s). |

**Action `issues`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `milestone_id` | string | Yes | The ID of a project or group milestone. Required for 'get', 'issues', 'merge_requests', 'burndown' action(s). |
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `page` | integer | No | Page number |

**Action `list`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `iids` | string[] | No | Return only the milestones having the given iid |
| `include_ancestors` | boolean | No | Include ancestor groups |
| `page` | integer | No | Page number |
| `search` | string | No | Return only milestones with a title or description matching the provided string |
| `state` | string | No | Return only active or closed milestones |
| `title` | string | No | Return only milestones with a title matching the provided string |
| `updated_after` | string | No | Return milestones updated after the specified date (ISO 8601 format) |
| `updated_before` | string | No | Return milestones updated before the specified date (ISO 8601 format) |

**Action `merge_requests`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `milestone_id` | string | Yes | The ID of a project or group milestone. Required for 'get', 'issues', 'merge_requests', 'burndown' action(s). |
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `page` | integer | No | Page number |

#### Example

```json
{
  "action": "list",
  "namespace": "my-group/my-project",
  "per_page": 10
}
```

---

### manage_milestone [tier: Free]

Create, update, or delete project/group milestones. Actions: create (title + optional dates/description), update (modify properties or close/activate), delete (remove permanently), promote (elevate project milestone to group). Related: browse_milestones for progress tracking.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `create` | Free | Create a new item |
| `update` | Free | Update an existing item |
| `delete` | Free | Delete an item |
| `promote` | Free | Perform promote operation |

#### Parameters

**Common** (all actions):

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `namespace` | string | Yes | Namespace path (group or project) |

**Action `create`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `title` | string | Yes | The title of the milestone |
| `description` | string | No | The description of the milestone |
| `due_date` | string | No | The due date of the milestone (YYYY-MM-DD) |
| `start_date` | string | No | The start date of the milestone (YYYY-MM-DD) |

**Action `delete`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `milestone_id` | string | Yes | The ID of a project or group milestone. Required for 'update', 'delete', 'promote' action(s). |

**Action `promote`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `milestone_id` | string | Yes | The ID of a project or group milestone. Required for 'update', 'delete', 'promote' action(s). |

**Action `update`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `milestone_id` | string | Yes | The ID of a project or group milestone. Required for 'update', 'delete', 'promote' action(s). |
| `description` | string | No | The new description of the milestone |
| `due_date` | string | No | The due date of the milestone (YYYY-MM-DD) |
| `start_date` | string | No | The start date of the milestone (YYYY-MM-DD) |
| `state_event` | string | No | State event to apply: 'close' or 'activate' |
| `title` | string | No | The new title of the milestone |

#### Example

```json
{
  "action": "create",
  "namespace": "my-group/my-project",
  "title": "Example title"
}
```

---

### browse_work_items [tier: Free]

Find and inspect issues, epics, tasks, and other work items. Actions: list (filter by type, state, text, author, assignees, labels, milestones or parent, applied before paging; sort), get (details by ID or namespace+iid), list_discussions (paginated comments, replies, and system notes), list_related_merge_requests (paginated merge requests that mention or are linked to a project work item), list_types (work item types of a namespace and the widgets each supports), list_saved_views (a namespace's saved views you can see), get_saved_view (a saved view's filters and sort with a page of its work items, flagged when not exact). Related: manage_work_item to create/update/delete.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `list` | Free | List work items with filtering |
| `get` | Free | Get single work item details |
| `list_discussions` | Free | Read work item comments, replies, and system notes |
| `list_related_merge_requests` | Free | List the merge requests GitLab relates to a project work item: those that mention it or are linked to it |
| `list_types` | Free | List the work item types of a namespace with the widgets each supports |
| `list_saved_views` | Free | List the saved work item views of a namespace that you can see |
| `get_saved_view` | Free | Read a saved view's filters, sort and a page of the work items it shows |

#### Parameters

**Action `get`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `id` | string | No | Work item ID to retrieve - use numeric ID from list results (e.g., '5953') |
| `iid` | string | No | Internal ID from URL (e.g., '95' from /issues/95). Use with namespace parameter. |
| `namespace` | string | No | Namespace path containing the work item (e.g., 'group/project') |

**Action `get_saved_view`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `first` | integer | Yes | Work items per page (1-100) |
| `namespace` | string | Yes | Namespace path the view belongs to (group or project) |
| `simple` | boolean | Yes | Return simplified work items with essential fields only |
| `view_id` | string | Yes | Saved view ID from list_saved_views (e.g., '42'); its global ID is also accepted |
| `after` | string | No | Cursor from the previous page of the same view (endCursor) |

**Action `list`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `first` | integer | Yes | Number of items to return |
| `namespace` | string | Yes | Namespace path (group or project). Groups return epics, projects return issues/tasks. |
| `simple` | boolean | Yes | Return simplified structure with essential fields only. RECOMMENDED: Use default true for most cases. |
| `state` | string[] | Yes | Filter by work item state. Defaults to OPEN items only. Use ["OPEN", "CLOSED"] for all items. |
| `after` | string | No | Cursor for pagination (use endCursor from previous response, with the same filters and sort) |
| `assignee_usernames` | string[] | No | Only items assigned to all of these usernames |
| `author_username` | string | No | Only items created by this username |
| `label_names` | string[] | No | Only items that have all of these labels |
| `milestone_titles` | string[] | No | Only items in one of these milestones, by title |
| `parent_ids` | string[] | No | Only direct children of these work items (IDs from list results) |
| `search` | string | No | Text to find in the title or description |
| `sort` | string | No | Order of the results; GitLab defaults to CREATED_DESC |
| `types` | string[] | No | Filter by work item types |

**Action `list_discussions`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `first` | integer | Yes | Discussions per page (1-20) |
| `notes_first` | integer | Yes | Notes per discussion (1-20) |
| `after` | string | No | Discussion cursor from the previous page |
| `discussion_id` | string | No | Expected discussion ID when continuing notes |
| `id` | string | No | Work item ID to retrieve - use numeric ID from list results (e.g., '5953') |
| `iid` | string | No | Internal ID from URL (e.g., '95' from /issues/95). Use with namespace parameter. |
| `namespace` | string | No | Namespace path containing the work item (e.g., 'group/project') |
| `notes_after` | string | No | Notes cursor. Reuse the discussion page cursor with first: 1 and discussion_id. |

**Action `list_related_merge_requests`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `first` | integer | Yes | Merge requests per page (1-100) |
| `after` | string | No | endCursor from the previous page of the same work item |
| `id` | string | No | Work item ID to retrieve - use numeric ID from list results (e.g., '5953') |
| `iid` | string | No | Internal ID from URL (e.g., '95' from /issues/95). Use with namespace parameter. |
| `namespace` | string | No | Namespace path containing the work item (e.g., 'group/project') |

**Action `list_saved_views`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `first` | integer | Yes | Views per page (1-100) |
| `namespace` | string | Yes | Namespace path (group or project) |
| `after` | string | No | Cursor from the previous page (endCursor) |
| `search` | string | No | Text to find in the view name or description |
| `subscribed_only` | boolean | No | Only views you are subscribed to |

**Action `list_types`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `namespace` | string | Yes | Namespace path (group or project) |

#### Example

```json
{
  "action": "list",
  "namespace": "my-group/my-project",
  "state": [],
  "first": 10,
  "simple": true
}
```

---

### manage_work_item [tier: Free]

Create, update, delete, reorder, or link work items (issues, epics, tasks). Actions: create (epics need GROUP namespace, issues/tasks need PROJECT), update (widgets: dates, time tracking, weight, iterations, health, progress, hierarchy; the description as a whole or by exact-fragment edits with a dry_run preview), reorder (issue card before/after other global IDs; board discovered internally), delete (permanent), delete_timelog (remove a time tracking entry by its global ID), add_link/remove_link (BLOCKS/BLOCKED_BY/RELATED), comment (add a note, optionally internal), reply (answer a thread from browse_work_items list_discussions), resolve_thread (resolve or reopen a resolvable thread). Works for project items and group epics. Related: browse_work_items for discovery.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `create` | Free | Create a new work item |
| `update` | Free | Update an existing work item |
| `delete` | Free | Delete a work item |
| `delete_timelog` | Free | Delete a time tracking entry from a work item |
| `add_link` | Free | Add a relationship link between two work items |
| `remove_link` | Free | Remove a relationship link between two work items |
| `reorder` | Free | Reorder an issue card without changing its list or hierarchy |
| `comment` | Free | Add a comment to a work item (issue, task, epic) |
| `reply` | Free | Reply to a thread of a work item's discussion |
| `resolve_thread` | Free | Resolve or reopen a resolvable thread of a work item |

#### Parameters

**Action `add_link`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `id` | string | Yes | Source work item ID |
| `linkType` | string | Yes | Relationship type: BLOCKS (this blocks target), BLOCKED_BY (this is blocked by target), RELATED (general relationship) |
| `targetId` | string | Yes | Target work item ID to link to |

**Action `comment`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `body` | string | Yes | Markdown text of the note. A line starting with / outside a code block is refused, so the text cannot run a GitLab quick action. |
| `id` | string | No | Work item ID - use numeric ID from list results (e.g., '5953'). GID format also accepted and auto-normalized (e.g., 'gid://gitlab/WorkItem/5953'). |
| `iid` | string | No | Internal ID from the URL (e.g. '95'). Use with namespace. |
| `internal` | boolean | No | Post as an internal note, visible only to members with at least the Reporter role. A reply takes the visibility of its thread. |
| `namespace` | string | No | Namespace path of the work item (group for epics, e.g. 'group/project') |

**Action `create`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `namespace` | string | Yes | CRITICAL: Namespace path (group OR project). For Epics use GROUP path (e.g. "my-group"). For Issues/Tasks use PROJECT path (e.g. "my-group/my-project"). |
| `title` | string | Yes | Title of the work item |
| `workItemType` | string | Yes | Type of work item |
| `assigneeIds` | string[] | No | Array of assignee user IDs |
| `childrenIds` | string[] | No | Array of child work item IDs to add |
| `color` | string | No | Custom hex color for epics (Ultimate tier) |
| `description` | string | No | Description of the work item |
| `dueDate` | string | No | Due date in YYYY-MM-DD format |
| `healthStatus` | string | No | Health status indicator (Ultimate tier) |
| `isFixed` | boolean | No | Fixed dates - not inherited from children (Premium tier) |
| `iterationId` | string | No | Iteration/sprint ID to assign (Premium tier) |
| `labelIds` | string[] | No | Array of label IDs |
| `milestoneId` | string | No | Milestone ID |
| `parentId` | string | No | Parent work item ID to set hierarchy relationship |
| `progressCurrentValue` | integer | No | Current progress value 0-100 for OKR key results (Premium tier) |
| `startDate` | string | No | Start date in YYYY-MM-DD format |
| `timeEstimate` | string | No | Time estimate (e.g. "1h 30m", "2d"). Applied via update after create. Check _warning in response if application failed. |
| `weight` | integer | No | Story points / weight value (Premium tier) |

**Action `delete`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `id` | string | Yes | Work item ID - use numeric ID from list results (e.g., '5953') |

**Action `delete_timelog`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `timelogId` | string | Yes | Global ID of the timelog entry (gid://gitlab/Timelog/N) — obtain from work item's TIME_TRACKING widget via browse_work_items get action |

**Action `remove_link`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `id` | string | Yes | Source work item ID |
| `targetId` | string | Yes | Target work item ID to unlink |

**Action `reorder`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `id` | string | Yes | Global work item ID of the issue to move, not its project-local IID |
| `afterId` | string | No | Global work item ID to place the issue after |
| `beforeId` | string | No | Global work item ID to place the issue before |

**Action `reply`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `body` | string | Yes | Markdown text of the note. A line starting with / outside a code block is refused, so the text cannot run a GitLab quick action. |
| `discussion_id` | string | Yes | Discussion ID from browse_work_items list_discussions (gid://gitlab/Discussion/&lt;id> or the bare &lt;id>); it must be a thread of this work item |
| `id` | string | No | Work item ID - use numeric ID from list results (e.g., '5953'). GID format also accepted and auto-normalized (e.g., 'gid://gitlab/WorkItem/5953'). |
| `iid` | string | No | Internal ID from the URL (e.g. '95'). Use with namespace. |
| `internal` | boolean | No | Post as an internal note, visible only to members with at least the Reporter role. A reply takes the visibility of its thread. |
| `namespace` | string | No | Namespace path of the work item (group for epics, e.g. 'group/project') |

**Action `resolve_thread`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `discussion_id` | string | Yes | Discussion ID from browse_work_items list_discussions (gid://gitlab/Discussion/&lt;id> or the bare &lt;id>); it must be a thread of this work item |
| `resolved` | boolean | Yes | true resolves the thread, false reopens it |
| `id` | string | No | Work item ID - use numeric ID from list results (e.g., '5953'). GID format also accepted and auto-normalized (e.g., 'gid://gitlab/WorkItem/5953'). |
| `iid` | string | No | Internal ID from the URL (e.g. '95'). Use with namespace. |
| `namespace` | string | No | Namespace path of the work item (group for epics, e.g. 'group/project') |

**Action `update`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `id` | string | Yes | Work item ID - use numeric ID from list results (e.g., '5953') |
| `addLabelIds` | string[] | No | Array of label IDs to ADD to existing labels. Can be used with removeLabelIds. Cannot be used with labelIds. |
| `assigneeIds` | string[] | No | Array of assignee user IDs |
| `childrenIds` | string[] | No | Array of child work item IDs to add |
| `color` | string | No | Custom hex color for epics (Ultimate tier) |
| `description` | string | No | Complete new description, replacing the current one. Excludes description_edits. |
| `description_edits` | object[] | No | Replace exact fragments of the current description instead of sending all of it; the rest is sent unchanged. Edits may not overlap or add a quick action line. GitLab has no atomic check, so a change saved by someone else between the read and the write is overwritten. Excludes description. |
| `dry_run` | boolean | No | With description_edits only: return the diff of the edited description without saving anything |
| `dueDate` | string \| null | No | Due date in YYYY-MM-DD format (null to clear) |
| `healthStatus` | string \| null | No | Health status indicator, null to clear (Ultimate tier) |
| `isFixed` | boolean | No | Fixed dates - not inherited from children (Premium tier) |
| `iterationId` | string \| null | No | Iteration/sprint ID, null to unassign (Premium tier) |
| `labelIds` | string[] | No | Array of label IDs to SET (replaces all existing labels). Cannot be used with addLabelIds or removeLabelIds. |
| `linkType` | string | No | Relationship type to create. Use with targetId to link work items during update. Applied via separate mutation after the main update. |
| `milestoneId` | string | No | Milestone ID |
| `parentId` | string \| null | No | Parent work item ID (null to unlink parent) |
| `progressCurrentValue` | integer | No | Current progress value 0-100 for OKR key results (Premium tier) |
| `removeLabelIds` | string[] | No | Array of label IDs to REMOVE from existing labels. Can be used with addLabelIds. Cannot be used with labelIds. |
| `startDate` | string \| null | No | Start date in YYYY-MM-DD format (null to clear) |
| `state` | string | No | State event for the work item (CLOSE, REOPEN) |
| `targetId` | string | No | Target work item ID to link to. Use with linkType to create a relationship during update. |
| `timeEstimate` | string | No | Time estimate in human-readable format (e.g. "1h 30m", "2d", "0h" to clear) |
| `timeSpent` | string | No | Time spent to log as timelog entry (e.g. "2h", "1h 30m") |
| `timeSpentAt` | string | No | When time was spent in ISO 8601 format (defaults to now) |
| `timeSpentSummary` | string | No | Summary/description of work done for the timelog entry |
| `title` | string | No | Title of the work item |
| `verificationStatus` | string | No | Set verification status for requirement work items: PASSED or FAILED (Ultimate tier). Creates a test report internally. |
| `weight` | integer \| null | No | Story points / weight value, null to clear (Premium tier) |

#### Example

```json
{
  "action": "create",
  "namespace": "my-group/my-project",
  "workItemType": "EPIC",
  "title": "Example title"
}
```

---

### browse_iterations [tier: Premium]

View group iterations for agile sprint planning. Actions: list (filter by state: current, upcoming, closed), get (retrieve specific iteration details). Related: browse_work_items for items in an iteration.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `list` | Premium | List iterations for a group |
| `get` | Premium | Get a specific iteration by ID |

#### Parameters

**Common** (all actions):

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `group_id` | string | Yes | Group ID or URL-encoded path. |

**Action `get`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `iteration_id` | string | Yes | Iteration ID. |

**Action `list`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `include_ancestors` | boolean | No | Include iterations from parent groups. |
| `page` | integer | No | Page number |
| `search` | string | No | Search iterations by title. |
| `state` | string | No | Filter by iteration state. |

#### Example

```json
{
  "action": "list",
  "group_id": "my-group",
  "per_page": 10
}
```

---

## CI/CD

### browse_pipelines [tier: Free]

Monitor CI/CD pipelines and read job logs or individual artifact files. Actions: list (filter by status/ref/source/username), get (pipeline details), jobs (list pipeline jobs), triggers (bridge/trigger jobs), artifacts (one page of a pipeline's jobs with the artifacts each uploaded: type, file name, format, size, expiry as GitLab reports it, and whether artifact_file reads it by report_type or by a path inside the archive; downstream_targets adds the child and multi-project pipelines its trigger jobs started, one level down, to inventory next), schedules (pipeline schedule definitions: cron, timezone, ref, next run, owner, active; filter active or inactive; input and variable values left out), job (single job details), log_sections (sections of a job log such as step_script, with line ranges and durations), logs (job console output; section reads within one section), log_grep (RE2 search over a whole job log with context, or within one section; with pipeline_id instead of job_id, searches the failed jobs of a pipeline and its child pipelines in one call, grouped per job; preset 'failures' finds errors without a pattern), artifact_file (bounded UTF-8 text with byte continuation; an archive entry by artifact_path, or a report uploaded through artifacts:reports, such as JUnit XML, by report_type), artifact_grep (RE2 search over one such text artifact file, with context, line numbers and byte offsets for artifact_file). Related: manage_pipeline to trigger/retry/cancel pipelines and play/retry/cancel individual jobs.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `list` | Free | List pipelines with filtering |
| `get` | Free | Get single pipeline details |
| `jobs` | Free | List jobs in a pipeline |
| `triggers` | Free | List bridge/trigger jobs in a pipeline |
| `artifacts` | Free | Inventory the artifacts a pipeline's jobs uploaded, one page of jobs at a time, with how artifact_file reads each one |
| `schedules` | Free | List pipeline schedule definitions (cron, timezone, ref, next run, owner, active); input and variable values are left out |
| `job` | Free | Get single job details |
| `log_sections` | Free | List the sections of a job log (runner steps such as step_script, and custom sections) with line ranges and durations |
| `logs` | Free | Read job logs with bounded memory and explicit byte truncation |
| `log_grep` | Free | Search a whole job log, or the logs of a pipeline's failed jobs, with RE2 patterns; returns matching lines with context and absolute line numbers |
| `artifact_file` | Free | Read one artifact file as bounded UTF-8 text: an archive entry by path, or a report such as JUnit XML by type |
| `artifact_grep` | Free | Search one text artifact file (an archive entry by path, or a report such as JUnit XML by type) with RE2 patterns; returns matching lines with context, absolute line numbers and the byte offset of each hunk for artifact_file |

#### Parameters

**Common** (all actions):

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `project_id` | string | Yes | Project ID or URL-encoded path |

**Action `artifact_file`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `byte_limit` | integer | Yes | Maximum source bytes returned (default: 64 KiB, max: 1 MiB). An undersized window cannot split a UTF-8 character |
| `byte_offset` | integer | Yes | Source byte offset (default: 0, max: 20 MiB); use next_byte_offset to preserve UTF-8 boundaries |
| `job_id` | string | Yes | The ID of the job that uploaded the artifacts |
| `artifact_path` | string | No | Relative path within artifacts:paths, such as reports/test-results.txt. A file uploaded only through artifacts:reports is not an archive entry: read it with report_type instead |
| `report_type` | string | No | Read a report the job uploaded through artifacts:reports, by its type (for example junit or sast), instead of an archive entry (GitLab 19.4+). Give it instead of artifact_path. Offsets and limits count the report's own bytes, after decompression |

**Action `artifact_grep`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `after` | integer | Yes | Context lines after each match (default: 2, max: 20) |
| `before` | integer | Yes | Context lines before each match (default: 2, max: 20) |
| `job_id` | string | Yes | The ID of the job that uploaded the artifacts |
| `max_matches` | integer | Yes | Matches to return (default: 50, max: 500); match_count still counts all |
| `patterns` | string[] | Yes | RE2 patterns (up to 8, 512 chars each); inline flags such as (?i). A line matches when any pattern does |
| `artifact_path` | string | No | Relative path within artifacts:paths, such as reports/test-results.txt. A file uploaded only through artifacts:reports is not an archive entry: read it with report_type instead |
| `invert` | boolean | No | Select lines that match no pattern instead of lines that match one |
| `report_type` | string | No | Read a report the job uploaded through artifacts:reports, by its type (for example junit or sast), instead of an archive entry (GitLab 19.4+). Give it instead of artifact_path. Offsets and limits count the report's own bytes, after decompression |
| `start_line` | integer | No | First line to search (0-based); pass resume_from from a truncated result. The first 20 MiB of the file are searched |

**Action `artifacts`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `pipeline_id` | string | Yes | The ID of the pipeline |
| `downstream_targets` | boolean | No | Also list the child and multi-project pipelines this pipeline's trigger jobs started, one level down, with the project and pipeline to inventory next (default: false) |
| `include_retried` | boolean | No | Include retried jobs in the response |
| `page` | integer | No | Page number |

**Action `get`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `pipeline_id` | string | Yes | The ID of the pipeline |

**Action `job`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `job_id` | string | Yes | The ID of the job |

**Action `jobs`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `pipeline_id` | string | Yes | The ID of the pipeline |
| `include_retried` | boolean | No | Include retried jobs in the response |
| `job_scope` | string[] | No | Scope of jobs to show |
| `page` | integer | No | Page number |

**Action `list`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `name` | string | No | Filter by name of user who triggered pipeline |
| `order_by` | string | No | Order pipelines by |
| `page` | integer | No | Page number |
| `ref` | string | No | Filter by branch or tag ref |
| `scope` | string | No | Pipeline scope filter |
| `sha` | string | No | Filter by SHA |
| `sort` | string | No | Sort order |
| `source` | string | No | Pipeline source filter |
| `status` | string | No | Pipeline status filter |
| `updated_after` | string | No | ISO 8601 datetime to filter by updated_after |
| `updated_before` | string | No | ISO 8601 datetime to filter by updated_before |
| `username` | string | No | Filter by username who triggered pipeline |
| `yaml_errors` | boolean | No | Filter by YAML errors |

**Action `log_grep`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `after` | integer | Yes | Context lines after each match (default: 2, max: 20) |
| `before` | integer | Yes | Context lines before each match (default: 2, max: 20) |
| `max_matches` | integer | Yes | Matches to return (default: 50, max: 500); match_count still counts all |
| `include_allowed_failures` | boolean | No | With pipeline_id: also search failed jobs and follow failed trigger jobs marked allow_failure (default: false) |
| `include_downstream` | boolean | No | With pipeline_id: also search jobs of child and multi-project pipelines started by its trigger jobs of any status, up to 2 levels down (default: true) |
| `invert` | boolean | No | Select lines that match no pattern instead of lines that match one |
| `job_id` | string | No | The job to search; omit when pipeline_id is given |
| `job_scope` | string[] | No | With pipeline_id: statuses of the jobs to search (default: failed) |
| `max_jobs` | integer | No | With pipeline_id: most jobs to search (default: 10, max: 20); further jobs are listed as skipped |
| `patterns` | string[] | No | RE2 patterns (up to 8, 512 chars each); inline flags such as (?i). A line matches when any pattern does |
| `pipeline_id` | string | No | Search the logs of this pipeline's jobs instead of one job, grouped per job; omit when job_id is given. Without patterns the failures preset is used |
| `preset` | string | No | failures: common compiler, test, interpreter and runner failure output. Usable alone or with patterns |
| `raw` | boolean | No | Match source bytes as stored. By default timestamps, ANSI escapes, CR rewrites and section markers are removed, as the GitLab log view shows them |
| `resume` | object[] | No | With pipeline_id: pass the resume list of a previous result to search only the jobs and lines it left |
| `section` | string | No | Only this log section, by its exact name from log_sections (for example step_script); an unknown name returns the available ones |
| `section_index` | integer | No | Which section of that name, counting from 0 (default: 0); requires section |
| `start_line` | integer | No | With job_id: first line to search (0-based); pass resume_from from a truncated result |

**Action `log_sections`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `job_id` | string | Yes | The ID of the job |

**Action `logs`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `job_id` | string | Yes | The ID of the job |
| `per_page` | integer | No | Maximum source lines to return (default: 200, max: 10000). Up to 16 KiB per line and 1 MiB per page of source bytes; omitted content is reported in truncation.lines. Use with start for pagination |
| `section` | string | No | Only this log section, by its exact name from log_sections (for example step_script); an unknown name returns the available ones |
| `section_index` | integer | No | Which section of that name, counting from 0 (default: 0); requires section |
| `start` | integer | No | Start from specific line number (0-based). Positive from beginning, negative from end (e.g., -100 = last 100 lines). Use nextStart from previous response to paginate. With section, counted within the section |

**Action `schedules`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `page` | integer | No | Page number |
| `schedule_scope` | string | No | Only active or only inactive schedules (default: both) |

**Action `triggers`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `pipeline_id` | string | Yes | The ID of the pipeline |
| `include_retried` | boolean | No | Include retried jobs in the response |
| `page` | integer | No | Page number |
| `trigger_scope` | string[] | No | Scope of trigger jobs to show |

#### Example

```json
{
  "action": "list",
  "project_id": "my-group/my-project",
  "per_page": 10
}
```

---

### manage_pipeline [tier: Free]

Trigger, retry, cancel or rename CI/CD pipelines and control individual jobs. Pipeline actions: create (run a pipeline on a branch/tag ref with variables or typed inputs, or a merge request pipeline with merge_request_iid), retry (re-run failed jobs), cancel (stop running pipeline), rename (set a pipeline's name, GitLab 16.6+). Job actions: play_job (trigger a manual/delayed job with variables), retry_job (re-run a single job), cancel_job (stop a running job). Related: browse_pipelines actions 'job'/'logs' for job details.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `create` | Free | Trigger a new pipeline: on a branch/tag (ref) or for a merge request (merge_request_iid). Exactly one target. |
| `retry` | Free | Re-run a failed/canceled pipeline |
| `cancel` | Free | Stop a running pipeline |
| `rename` | Free | Set the name of a pipeline (GitLab 16.6+) |
| `play_job` | Free | Trigger a manual job |
| `retry_job` | Free | Re-run a failed/canceled job |
| `cancel_job` | Free | Stop a running job |

#### Parameters

**Action `cancel`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `pipeline_id` | string | Yes | The ID of the pipeline |
| `project_id` | string | Yes | Project ID or URL-encoded path |

**Action `cancel_job`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `job_id` | string | Yes | The ID of the job |
| `project_id` | string | Yes | Project ID or URL-encoded path |
| `force` | boolean | No | Force cancellation of the job |

**Action `create`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `project_id` | string | Yes | Project ID or URL-encoded path. For a merge request pipeline: the project the merge request belongs to (the target project of a fork MR). |
| `inputs` | object | No | Typed pipeline inputs defined in the .gitlab-ci.yml spec (GitLab 17.10+), for a branch/tag pipeline. Keys must match input names in the pipeline spec. |
| `merge_request_iid` | string | No | Internal ID of a merge request to run a merge request pipeline for (source merge_request_event; a merged results pipeline when the project enables them). Not combinable with ref, variables or inputs. |
| `ref` | string | No | The branch or tag to run a branch/tag pipeline on. Omit with merge_request_iid. |
| `variables` | object[] | No | CI/CD variables to pass to a branch/tag pipeline (key-value pairs with optional type) |

**Action `play_job`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `job_id` | string | Yes | The ID of the job |
| `project_id` | string | Yes | Project ID or URL-encoded path |
| `job_variables_attributes` | object[] | No | Variables to pass to the job |

**Action `rename`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `name` | string | Yes | New pipeline name, 1 to 255 characters after trimming |
| `pipeline_id` | string | Yes | The ID of the pipeline |
| `project_id` | string | Yes | Project ID or URL-encoded path |

**Action `retry`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `pipeline_id` | string | Yes | The ID of the pipeline |
| `project_id` | string | Yes | Project ID or URL-encoded path |

**Action `retry_job`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `job_id` | string | Yes | The ID of the job |
| `project_id` | string | Yes | Project ID or URL-encoded path |

#### Example

```json
{
  "action": "create",
  "project_id": "my-group/my-project",
  "ref": "main"
}
```

---

### browse_variables [tier: Free]

List and inspect CI/CD variables for projects or groups. Actions: list (all variables with pagination), get (single variable by key with environment scope filter). Related: manage_variable to create/update/delete.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `list` | Free | List all CI/CD variables |
| `get` | Free | Get a single CI/CD variable by key |

#### Parameters

**Common** (all actions):

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `namespace` | string | Yes | Namespace path (group or project) |

**Action `get`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `key` | string | Yes | The key of the CI/CD variable. Maximum 255 characters, alphanumeric and underscore only. |
| `filter` | object | No | Filter parameters for variable lookup |

**Action `list`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `page` | integer | No | Page number |

#### Example

```json
{
  "action": "list",
  "namespace": "my-group/my-project",
  "per_page": 10
}
```

---

### manage_variable [tier: Free]

Create, update, or delete CI/CD variables with environment scoping. Actions: create (key + value, set scope/protection/masking), update (modify value or settings), delete (remove permanently). Related: browse_variables for discovery.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `create` | Free | Create a new CI/CD variable |
| `update` | Free | Update an existing CI/CD variable |
| `delete` | Free | Delete a CI/CD variable |

#### Parameters

**Common** (all actions):

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `key` | string | Yes | The key of the CI/CD variable. Maximum 255 characters, only alphanumeric and underscore characters allowed. |
| `namespace` | string | Yes | Namespace path (group or project) |

**Action `create`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `value` | string | Yes | The value of the CI/CD variable. For file type variables, this is the file content. |
| `description` | string | No | Optional description explaining the purpose of this variable (GitLab 16.2+). |
| `environment_scope` | string | No | The environment scope. Use "*" for all environments (default), or specify like "production", "staging". |
| `masked` | boolean | No | Whether this variable should be masked in job logs. MASKING REQUIREMENTS: Value must be at least 8 characters, single line with no spaces, only A-Z a-z 0-9 + / = . ~ - _ @ : characters. |
| `protected` | boolean | No | Whether this variable is protected. Protected variables are only available to protected branches/tags. |
| `raw` | boolean | No | Whether variable expansion is disabled. When true, variables like $OTHER_VAR in the value will NOT be expanded. |
| `variable_type` | string | No | The type of variable: "env_var" for environment variables (default) or "file" for file variables. |

**Action `delete`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `filter` | object | No | Filter parameters to identify the specific variable |

**Action `update`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `description` | string | No | Optional description explaining the purpose of this variable (GitLab 16.2+). |
| `environment_scope` | string | No | The environment scope. Use "*" for all environments (default), or specify like "production", "staging". |
| `filter` | object | No | Filter parameters to identify the specific variable |
| `masked` | boolean | No | Whether this variable should be masked in job logs. MASKING REQUIREMENTS: Value must be at least 8 characters, single line with no spaces, only A-Z a-z 0-9 + / = . ~ - _ @ : characters. |
| `protected` | boolean | No | Whether this variable is protected. Protected variables are only available to protected branches/tags. |
| `raw` | boolean | No | Whether variable expansion is disabled. When true, variables like $OTHER_VAR in the value will NOT be expanded. |
| `value` | string | No | The value of the CI/CD variable. For file type variables, this is the file content. |
| `variable_type` | string | No | The type of variable: "env_var" for environment variables (default) or "file" for file variables. |

#### Example

```json
{
  "action": "create",
  "namespace": "my-group/my-project",
  "key": "example_key",
  "value": "example_value"
}
```

---

## Integrations & Content

### browse_wiki [tier: Free]

Read wiki pages in projects or groups. Actions: list (all pages with metadata), get (page content by slug). Related: manage_wiki to create/update/delete.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `list` | Free | List all wiki pages |
| `get` | Free | Get a single wiki page by slug |

#### Parameters

**Common** (all actions):

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `namespace` | string | Yes | Namespace path (group or project) |

**Action `get`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `slug` | string | Yes | URL-encoded slug of the wiki page |

**Action `list`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `page` | integer | No | Page number |
| `with_content` | boolean | No | Include content of the wiki pages |

#### Example

```json
{
  "action": "list",
  "namespace": "my-group/my-project",
  "per_page": 10
}
```

---

### manage_wiki [tier: Free]

Create, update, or delete wiki pages. Actions: create (new page with title/content/format), update (modify content or title), delete (remove permanently). Related: browse_wiki to read pages.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `create` | Free | Create a new wiki page |
| `update` | Free | Update an existing wiki page |
| `delete` | Free | Delete a wiki page |

#### Parameters

**Common** (all actions):

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `namespace` | string | Yes | Namespace path (group or project) |

**Action `create`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `content` | string | Yes | Content of the wiki page |
| `title` | string | Yes | Title of the wiki page |
| `format` | string | No | Content format (markdown, rdoc, asciidoc, org). Defaults to markdown. |

**Action `delete`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `slug` | string | Yes | URL-encoded slug of the wiki page |

**Action `update`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `slug` | string | Yes | URL-encoded slug of the wiki page |
| `content` | string | No | New content of the wiki page |
| `format` | string | No | Content format (markdown, rdoc, asciidoc, org). Defaults to markdown. |
| `title` | string | No | Rename the page, changing its slug/URL. A leaf-only title keeps the current directory; a title containing / specifies the full destination path. Omit title to preserve the existing path when updating content or format. |

#### Example

```json
{
  "action": "create",
  "namespace": "my-group/my-project",
  "title": "Example title",
  "content": "File content here"
}
```

---

### browse_snippets [tier: Free]

Find and read code snippets with versioning support. Actions: list (personal/project/public scope with filtering), get (snippet metadata or raw file content). Related: manage_snippet to create/update.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `list` | Free | List snippets with filtering by scope and visibility |
| `get` | Free | Get single snippet details or raw content |

#### Parameters

**Action `get`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `id` | string | Yes | The ID of the snippet to retrieve |
| `raw` | boolean | Yes | Return raw content of snippet files instead of metadata |
| `projectId` | string | No | Project ID or URL-encoded path. Required for project snippets, leave empty for personal snippets |

**Action `list`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `scope` | string | Yes | Scope of snippets: "personal" for current user, "project" for project-specific (requires projectId), "public" for all public snippets |
| `created_after` | string | No | Return snippets created after this date (ISO 8601). Example: '2024-01-01T00:00:00Z' |
| `created_before` | string | No | Return snippets created before this date (ISO 8601). Example: '2024-12-31T23:59:59Z' |
| `page` | integer | No | Page number |
| `projectId` | string | No | Project ID or URL-encoded path. Required when scope is 'project' |
| `visibility` | string | No | Filter by visibility: private (author only), internal (authenticated users), public (everyone) |

#### Example

```json
{
  "action": "list",
  "scope": "personal",
  "per_page": 10
}
```

---

### manage_snippet [tier: Free]

Create, update, or delete code snippets with multi-file support. Actions: create (new snippet with files and visibility), update (modify content/metadata, file operations), delete (remove permanently). Related: browse_snippets for discovery.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `create` | Free | Create a new snippet with one or more files |
| `update` | Free | Update an existing snippet metadata or files |
| `delete` | Free | Permanently delete a snippet |

#### Parameters

**Action `create`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `files` | object[] | Yes | Array of files to include. At least one file required. Each needs file_path and content |
| `title` | string | Yes | The title of the snippet. Displayed in snippet list and as page title. Max 255 chars |
| `visibility` | string | Yes | Visibility: 'private' (author only), 'internal' (authenticated users), 'public' (everyone). Defaults to 'private' |
| `description` | string | No | Optional description explaining the snippet purpose. Supports markdown |
| `projectId` | string | No | Project ID or URL-encoded path to create a project snippet. Leave empty for personal snippet |

**Action `delete`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `id` | string | Yes | The ID of the snippet to delete. This operation cannot be undone |
| `projectId` | string | No | Project ID or URL-encoded path. Required for project snippets, leave empty for personal |

**Action `update`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `id` | string | Yes | The ID of the snippet to update |
| `description` | string | No | Update the snippet description. Supports markdown |
| `files` | object[] | No | Array of file operations. Each file must specify 'action': create/update/delete/move. Move requires previous_path |
| `projectId` | string | No | Project ID or URL-encoded path. Required for project snippets, leave empty for personal |
| `title` | string | No | Update the snippet title. Max 255 chars |
| `visibility` | string | No | Update the visibility level |

#### Example

```json
{
  "action": "create",
  "title": "Example title",
  "visibility": "private",
  "files": []
}
```

---

### browse_webhooks [tier: Free]

List and inspect webhook configurations for projects or groups. Actions: list (all webhooks with event types and status), get (webhook details by ID). Related: manage_webhook to create/update/delete/test.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `list` | Free | List all webhooks for a project or group |
| `get` | Free | Get webhook details by ID |

#### Parameters

**Common** (all actions):

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `scope` | string | Yes | Scope of webhook (project or group) |
| `groupId` | string | No | Group ID or path (required if scope=group) |
| `projectId` | string | No | Project ID or path (required if scope=project) |

**Action `get`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `hookId` | string | Yes | Webhook ID (required) |

**Action `list`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `page` | integer | No | Page number |

#### Example

```json
{
  "action": "list",
  "scope": "project",
  "per_page": 10
}
```

---

### manage_webhook [tier: Free]

Create, update, delete, or test webhooks for event-driven automation. Actions: create (URL + event types + optional secret), update (modify settings), delete (remove), test (trigger delivery for specific event). Related: browse_webhooks for inspection.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `create` | Free | Create a new item |
| `update` | Free | Update an existing item |
| `delete` | Free | Delete an item |
| `test` | Free | Test a webhook |

#### Parameters

**Common** (all actions):

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `scope` | string | Yes | Scope of webhook (project or group) |
| `groupId` | string | No | Group ID or path (required if scope=group) |
| `projectId` | string | No | Project ID or path (required if scope=project) |

**Action `create`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `url` | string | Yes | Webhook URL (required) |
| `confidential_issues_events` | boolean | No | Enable confidential issue events |
| `confidential_note_events` | boolean | No | Enable confidential note events |
| `deployment_events` | boolean | No | Enable deployment events |
| `description` | string | No | Webhook description (GitLab 17.1+) |
| `emoji_events` | boolean | No | Enable emoji events |
| `enable_ssl_verification` | boolean | No | Enable SSL certificate verification |
| `feature_flag_events` | boolean | No | Enable feature flag events |
| `issues_events` | boolean | No | Enable issue events |
| `job_events` | boolean | No | Enable job/build events |
| `member_events` | boolean | No | Enable member events |
| `merge_requests_events` | boolean | No | Enable merge request events |
| `name` | string | No | Human-readable webhook name (GitLab 17.1+) |
| `note_events` | boolean | No | Enable note/comment events |
| `pipeline_events` | boolean | No | Enable pipeline events |
| `project_events` | boolean | No | Enable project events (group webhooks only) |
| `push_events` | boolean | No | Enable push events |
| `push_events_branch_filter` | string | No | Branch filter for push events (wildcard supported) |
| `releases_events` | boolean | No | Enable release events |
| `resource_access_token_events` | boolean | No | Enable resource access token events |
| `subgroup_events` | boolean | No | Enable subgroup events (group webhooks only) |
| `tag_push_events` | boolean | No | Enable tag push events |
| `token` | string | No | Secret token for webhook validation |
| `wiki_page_events` | boolean | No | Enable wiki page events |

**Action `delete`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `hookId` | string | Yes | Webhook ID (required) |

**Action `test`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `hookId` | string | Yes | Webhook ID (required) |
| `trigger` | string | Yes | Event type to test (required) |

**Action `update`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `hookId` | string | Yes | Webhook ID (required) |
| `confidential_issues_events` | boolean | No | Enable confidential issue events |
| `confidential_note_events` | boolean | No | Enable confidential note events |
| `deployment_events` | boolean | No | Enable deployment events |
| `description` | string | No | Webhook description (GitLab 17.1+) |
| `emoji_events` | boolean | No | Enable emoji events |
| `enable_ssl_verification` | boolean | No | Enable SSL certificate verification |
| `feature_flag_events` | boolean | No | Enable feature flag events |
| `issues_events` | boolean | No | Enable issue events |
| `job_events` | boolean | No | Enable job/build events |
| `member_events` | boolean | No | Enable member events |
| `merge_requests_events` | boolean | No | Enable merge request events |
| `name` | string | No | Human-readable webhook name (GitLab 17.1+) |
| `note_events` | boolean | No | Enable note/comment events |
| `pipeline_events` | boolean | No | Enable pipeline events |
| `project_events` | boolean | No | Enable project events (group webhooks only) |
| `push_events` | boolean | No | Enable push events |
| `push_events_branch_filter` | string | No | Branch filter for push events (wildcard supported) |
| `releases_events` | boolean | No | Enable release events |
| `resource_access_token_events` | boolean | No | Enable resource access token events |
| `subgroup_events` | boolean | No | Enable subgroup events (group webhooks only) |
| `tag_push_events` | boolean | No | Enable tag push events |
| `token` | string | No | Secret token for webhook validation |
| `url` | string | No | Webhook URL |
| `wiki_page_events` | boolean | No | Enable wiki page events |

#### Example

```json
{
  "action": "create",
  "scope": "project",
  "url": "https://example.com/webhook"
}
```

---

### browse_integrations [tier: Free]

Discover active project integrations and their configuration. Actions: list (all active: Slack, Jira, Discord, Teams, Jenkins, etc.), get (specific integration settings by slug). Related: manage_integration to configure/disable.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `list` | Free | List all active integrations for a project |
| `get` | Free | Get integration settings (read-only) |

#### Parameters

**Common** (all actions):

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `project_id` | string | Yes | Project ID or URL-encoded path |

**Action `get`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `integration` | string | Yes | Integration type slug (e.g., slack, jira, discord). Note: gitlab-slack-application cannot be created via API - it requires OAuth installation from GitLab UI. |

**Action `list`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `page` | integer | No | Page number |

#### Example

```json
{
  "action": "list",
  "project_id": "my-group/my-project",
  "per_page": 10
}
```

---

### manage_integration [tier: Free]

Configure or disable project integrations (50+ supported). Actions: update (enable/modify with integration-specific config), disable (deactivate integration). Note: gitlab-slack-application requires OAuth install from GitLab UI. Related: browse_integrations for discovery.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `update` | Free | Update or enable integration with specific config |
| `disable` | Free | Disable and remove integration |

#### Parameters

**Common** (all actions):

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `integration` | string | Yes | Integration type slug (e.g., slack, jira, discord). Note: gitlab-slack-application cannot be created via API - it requires OAuth installation from GitLab UI. |
| `project_id` | string | Yes | Project ID or URL-encoded path |

**Action `update`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `active` | boolean | No | Enable or disable the integration without full configuration |
| `confidential_issues_events` | boolean | No | Trigger integration on confidential issue events |
| `config` | object | No | Integration-specific configuration parameters. Pass as key-value pairs. Examples: webhook_url, token, channel, etc. See GitLab API documentation for integration-specific fields. |
| `deployment_events` | boolean | No | Trigger integration on deployment events |
| `issues_events` | boolean | No | Trigger integration on issue events |
| `job_events` | boolean | No | Trigger integration on job events |
| `merge_requests_events` | boolean | No | Trigger integration on merge request events |
| `note_events` | boolean | No | Trigger integration on note events |
| `pipeline_events` | boolean | No | Trigger integration on pipeline events |
| `push_events` | boolean | No | Trigger integration on push events |
| `releases_events` | boolean | No | Trigger integration on release events |
| `tag_push_events` | boolean | No | Trigger integration on tag push events |
| `vulnerability_events` | boolean | No | Trigger integration on vulnerability events |
| `wiki_page_events` | boolean | No | Trigger integration on wiki page events |

#### Example

```json
{
  "action": "update",
  "project_id": "my-group/my-project",
  "integration": "slack"
}
```

---

## Discovery

### browse_search [tier: Premium*]

Search across GitLab resources globally or within a scope. Actions: global (entire instance), project (within specific project), group (within specific group), semantic (a project's code by meaning, through GitLab's own semantic search). Searchable: projects, groups, issues, work_items (every work item type), merge_requests, milestones, users, blobs (code), commits, wiki_blobs, notes.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `global` | Free | Search across the GitLab instance. blobs requires Advanced Search or exact code search; commits, notes and wiki_blobs require Advanced Search. Use project search when unavailable. |
| `project` | Free | Search within a specific project |
| `group` | Free | Search within a group and its subgroups. blobs requires Advanced Search or exact code search; commits, notes and wiki_blobs require Advanced Search. Use project search when unavailable. |
| `semantic` | Premium | Search a project's code by meaning rather than keywords, through the semantic search GitLab itself provides (Premium or Ultimate with GitLab Duo, GitLab 18.11+, project indexed). Results are grouped by file with matching line ranges and scores. Use project search with scope blobs for exact keyword matches. |

#### Parameters

**Action `global`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `scope` | string | Yes | Search scope determining what type of resources to search. work_items returns every work item type, not only issues (instance-wide from GitLab 18.11; a project or group is searched through its work item listing before that); groups is searched natively from GitLab 19.4 and listed by name before that |
| `search` | string | Yes | Search query string (minimum 1 character) |
| `confidential` | boolean | No | Filter by confidentiality (for issues and work_items scopes, Premium only) |
| `order_by` | string | No | Sort results by field |
| `page` | integer | No | Page number |
| `sort` | string | No | Sort direction |
| `state` | string | No | Filter by state (for issues, work_items and merge_requests scopes) |
| `work_item_types` | string[] | No | Filter the work_items scope by work item type; only valid with scope work_items |

**Action `group`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `group_id` | string | Yes | Group ID or URL-encoded path (e.g., 'my-group' or '123') |
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `scope` | string | Yes | Search scope determining what type of resources to search. work_items returns every work item type, not only issues (instance-wide from GitLab 18.11; a project or group is searched through its work item listing before that); groups is searched natively from GitLab 19.4 and listed by name before that |
| `search` | string | Yes | Search query string (minimum 1 character) |
| `confidential` | boolean | No | Filter by confidentiality (for issues and work_items scopes, Premium only) |
| `order_by` | string | No | Sort results by field |
| `page` | integer | No | Page number |
| `sort` | string | No | Sort direction |
| `state` | string | No | Filter by state (for issues, work_items and merge_requests scopes) |
| `work_item_types` | string[] | No | Filter the work_items scope by work item type; only valid with scope work_items |

**Action `project`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `project_id` | string | Yes | Project ID or URL-encoded path (e.g., 'group/project' or '123') |
| `scope` | string | Yes | Search scope determining what type of resources to search. work_items returns every work item type, not only issues (instance-wide from GitLab 18.11; a project or group is searched through its work item listing before that); groups is searched natively from GitLab 19.4 and listed by name before that |
| `search` | string | Yes | Search query string (minimum 1 character) |
| `confidential` | boolean | No | Filter by confidentiality (for issues and work_items scopes, Premium only) |
| `order_by` | string | No | Sort results by field |
| `page` | integer | No | Page number |
| `ref` | string | No | Branch/tag reference for code search (blobs, commits) |
| `sort` | string | No | Sort direction |
| `state` | string | No | Filter by state (for issues, work_items and merge_requests scopes) |
| `work_item_types` | string[] | No | Filter the work_items scope by work item type; only valid with scope work_items |

**Action `semantic`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `project_id` | string | Yes | Project ID or URL-encoded path (e.g., 'group/project' or '123') |
| `search` | string | Yes | Natural language query, e.g. 'authentication middleware' |
| `directory_path` | string | No | Restrict the search to files under this relative directory, e.g. 'app/services/' |
| `knn` | integer | No | Nearest neighbours GitLab considers; higher improves recall, slower (1-100) |
| `limit` | integer | No | Maximum number of code snippets to return (1-100; omitted, the GitLab version's own default) |

#### Example

```json
{
  "action": "global",
  "scope": "projects",
  "search": "example_search",
  "per_page": 10
}
```

---

## Session

### manage_context

View the connection's configuration and manage its GitLab accounts. Actions: show (current host/preset/scope/mode), list_presets (available tool configurations), whoami (token introspection with live refresh - detects permission changes and updates available tools), list_accounts (GitLab accounts of this connection, on one or several instances; with several, tool calls name theirs in the 'account' argument), link_account (sign in with another account, e.g. a personal GitLab.com account next to a company instance, and link it), unlink_account (remove a linked account). Preset, scope and read-only mode are account settings: change them with update_settings. Use whoami to diagnose access issues and verify token permissions.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `show` | Unknown | Display current context including host, preset, scope, and mode |
| `list_presets` | Unknown | List all available presets with descriptions |
| `whoami` | Unknown | Get authentication status, token capabilities, and server configuration. Re-introspects token to detect permission changes - if scopes changed, automatically refreshes available tools (scopesRefreshed=true in response). Use to diagnose access issues or verify new token permissions are active. |
| `list_accounts` | Unknown | List the GitLab accounts this connection can use, on one or several instances. With more than one, a tool call names the one it works with in its 'account' argument |
| `link_account` | Unknown | Sign in with another GitLab account, on this or another configured instance, and link it to this connection. Returns a sign-in link the user opens in the browser |
| `unlink_account` | Unknown | Remove a linked account from this connection and revoke its OAuth grant |

#### Parameters

**Action `link_account`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `instance` | string | No | Instance URL of the account to link (e.g. 'https://gitlab.com'); default: this connection's instance |

**Action `show`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `account` | string | No | Account id from list_accounts whose context to show; default: the connection's own account |

**Action `unlink_account`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `account` | string | Yes | Account id from list_accounts |

#### Example

```json
{
  "action": "show"
}
```

---

## Other

### get_profile

Identify the GitLab account this connection uses: a stable account id, display name, email when GitLab provides it, and the username with its instance.

---

### get_settings

Show this account's settings, which apply to all of its chats: working preset, read-only mode, working project or group, and which tool groups are on, with what each can be set to.

---

### update_settings

Change this account's settings, at once for all of its chats. Pass only the settings to change, by the names get_settings lists; the others keep their value. Nothing is saved when any value is invalid. Returns the saved values.

#### Parameters

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `set` | object | Yes | Settings to change, by name; settings left out keep their value. |

#### Example

```json
{
  "set": {
    "readOnly": true
  }
}
```

---

### check_connection

Check the GitLab connection: which account it uses, whether GitLab answers, the restrictions in effect, and what to do about problems.

---

### open_settings_panel

Open the GitLab connection panel to search projects and groups, choose where the account works, and check the connection. With several accounts the panel switches between them and opens on the one named.

---

### find_scope_targets

Find projects you are a member of and groups you can see by name or path, to choose a working scope.

#### Parameters

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `query` | string | Yes | Part of a project or group name or path. |

#### Example

```json
{
  "query": "example_query"
}
```

---

### browse_job_token_scope [tier: Free]

Inspect a project CI/CD job token inbound access scope. Actions: get (the inbound/outbound scope toggles), list_projects (projects allowed to reach this project via CI_JOB_TOKEN), list_groups (groups on the allowlist). Related: manage_job_token_scope to change the allowlist.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `get` | Free | Get the job token scope settings (inbound_enabled / outbound_enabled) |
| `list_projects` | Free | List projects on the inbound job token allowlist for this project |
| `list_groups` | Free | List groups on the inbound job token allowlist for this project |

#### Parameters

**Common** (all actions):

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `project_id` | string | Yes | Project whose job token scope is inspected. Numeric ID or URL-encoded path (e.g. 'group/project' or '123'). |

**Action `list_groups`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `page` | integer | No | Page number |

**Action `list_projects`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `page` | integer | No | Page number |

#### Example

```json
{
  "action": "get",
  "project_id": "my-group/my-project"
}
```

---

### manage_job_token_scope [tier: Free]

Manage a project CI/CD job token inbound allowlist. Actions: set_enabled (turn allowlist enforcement on/off), add_project / remove_project (grant or revoke a project), add_group / remove_group (grant or revoke a group). Required to allow cross-project CI_JOB_TOKEN access once the legacy open-access mode is removed. Related: browse_job_token_scope to inspect.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `set_enabled` | Free | Enable or disable inbound job token access restriction (allowlist enforcement) |
| `add_project` | Free | Add a project to the inbound job token allowlist |
| `remove_project` | Free | Remove a project from the inbound job token allowlist |
| `add_group` | Free | Add a group to the inbound job token allowlist |
| `remove_group` | Free | Remove a group from the inbound job token allowlist |

#### Parameters

**Common** (all actions):

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `project_id` | string | Yes | Project whose job token scope is modified. Numeric ID or URL-encoded path (e.g. 'group/project' or '123'). |

**Action `add_group`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `target_group_id` | integer | Yes | Numeric ID of the group to add/remove from the inbound allowlist. |

**Action `add_project`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `target_project_id` | integer | Yes | Numeric ID of the project to add/remove from the inbound allowlist. |

**Action `remove_group`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `target_group_id` | integer | Yes | Numeric ID of the group to add/remove from the inbound allowlist. |

**Action `remove_project`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `target_project_id` | integer | Yes | Numeric ID of the project to add/remove from the inbound allowlist. |

**Action `set_enabled`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `enabled` | boolean | Yes | When true, only allowlisted projects/groups may access this project via CI_JOB_TOKEN. |

#### Example

```json
{
  "action": "set_enabled",
  "project_id": "my-group/my-project",
  "enabled": true
}
```

---

### browse_deploy_keys [tier: Free]

List and inspect deploy keys (SSH keys granting repo access to CI/automation). Actions: list (a project’s keys, or all instance keys when project_id is omitted — admin only), get (a single project key by ID). Related: manage_deploy_key to add/enable/update/delete.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `list` | Free | List deploy keys. With project_id: the keys on that project. Without project_id: all deploy keys across the instance (requires admin). |
| `get` | Free | Get a single project deploy key by ID |

#### Parameters

**Action `get`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `key_id` | integer | Yes | Numeric deploy key ID. |
| `project_id` | string | Yes | Project ID or URL-encoded path (e.g. 'group/project' or '123'). |

**Action `list`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `page` | integer | No | Page number |
| `project_id` | string | No | Project to list keys for. Omit to list all instance deploy keys (admin only). |
| `public` | boolean | No | Instance list only: when true, return only the public (non-sensitive) fields. |

#### Example

```json
{
  "action": "list",
  "per_page": 10
}
```

---

### manage_deploy_key [tier: Free]

Add, enable, update, or remove project deploy keys. Actions: add (register a new SSH public key with title and optional push access/expiry), enable (attach an existing key from another project), update (change title or can_push), delete (remove from this project). Related: browse_deploy_keys to inspect.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `add` | Free | Add a deploy key to the project |
| `enable` | Free | Enable an existing deploy key (from another project) on this project |
| `update` | Free | Update a deploy key title or push permission |
| `delete` | Free | Remove a deploy key from the project |

#### Parameters

**Common** (all actions):

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `project_id` | string | Yes | Project ID or URL-encoded path (e.g. 'group/project' or '123'). |

**Action `add`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `key` | string | Yes | The SSH public key (e.g. "ssh-ed25519 AAAA... comment"). |
| `title` | string | Yes | Human-readable name for the deploy key. |
| `can_push` | boolean | No | Whether the key may push to the repository (read/write). Default false (read-only). |
| `expires_at` | string | No | Optional expiry date in YYYY-MM-DD format (e.g. "2026-12-31"). |

**Action `delete`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `key_id` | integer | Yes | Numeric deploy key ID. |

**Action `enable`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `key_id` | integer | Yes | Numeric deploy key ID. |

**Action `update`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `key_id` | integer | Yes | Numeric deploy key ID. |
| `can_push` | boolean | No | Whether the key may push to the repository (read/write). Default false (read-only). |
| `title` | string | No | New title for the deploy key. |

#### Example

```json
{
  "action": "add",
  "project_id": "my-group/my-project",
  "title": "Example title",
  "key": "example_key"
}
```

---

### browse_environments [tier: Free]

Inspect project environments and their deployments. Actions: list (environments filtered by state/name), get (single environment with its last deployment), list_deployments (deployment history, filterable by environment and status). Related: manage_environment to create, update, stop, or delete environments and update deployment status.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `list` | Free | List environments for a project |
| `get` | Free | Get a single environment by ID, including its last deployment |
| `list_deployments` | Free | List deployments for a project, optionally filtered by environment |

#### Parameters

**Common** (all actions):

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `project_id` | string | Yes | Project ID or URL-encoded path (e.g., 'my-group/my-project') |

**Action `get`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `environment_id` | integer | Yes | Numeric ID of the environment |

**Action `list`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `name` | string | No | Return the environment with this exact name |
| `page` | integer | No | Page number |
| `search` | string | No | Return environments matching this search term (min 3 characters) |
| `states` | string | No | Filter environments by state |

**Action `list_deployments`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `environment` | string | No | Filter deployments by environment name |
| `finished_after` | string | No | Return deployments finished after this ISO 8601 date (requires order_by=finished_at) |
| `finished_before` | string | No | Return deployments finished before this ISO 8601 date (requires order_by=finished_at) |
| `order_by` | string | No | Order deployments by field (default: id) |
| `page` | integer | No | Page number |
| `sort` | string | No | Sort direction (default: asc) |
| `status` | string | No | Filter deployments by status |
| `updated_after` | string | No | Return deployments updated after this ISO 8601 date |
| `updated_before` | string | No | Return deployments updated before this ISO 8601 date |

#### Example

```json
{
  "action": "list",
  "project_id": "my-group/my-project",
  "per_page": 10
}
```

---

### manage_environment [tier: Free]

Create and control project environments and deployment status. Actions: create (new environment), update (external_url/tier/description), stop (required before delete), delete (stopped environment), update_deployment_status (set a non-pipeline deployment to running/success/failed/canceled). Related: browse_environments to list and inspect.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `create` | Free | Create a new environment |
| `update` | Free | Update an existing environment (name cannot be changed via the API) |
| `stop` | Free | Stop an environment (required before it can be deleted) |
| `delete` | Free | Delete a stopped environment |
| `update_deployment_status` | Free | Update the status of a deployment. Only deployments not tied to a pipeline job can be updated. |

#### Parameters

**Common** (all actions):

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `project_id` | string | Yes | Project ID or URL-encoded path (e.g., 'my-group/my-project') |

**Action `create`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `name` | string | Yes | Name of the environment |
| `description` | string | No | Description of the environment |
| `external_url` | string | No | URL where the deployed environment can be reached (e.g., https://staging.example.com) |
| `tier` | string | No | Deployment tier of the environment |

**Action `delete`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `environment_id` | integer | Yes | Numeric ID of the environment |

**Action `stop`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `environment_id` | integer | Yes | Numeric ID of the environment |
| `force` | boolean | No | Force the stop, skipping the on_stop action if one is defined |

**Action `update`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `environment_id` | integer | Yes | Numeric ID of the environment |
| `description` | string | No | Description of the environment |
| `external_url` | string | No | URL where the deployed environment can be reached (e.g., https://staging.example.com) |
| `tier` | string | No | Deployment tier of the environment |

**Action `update_deployment_status`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `deployment_id` | integer | Yes | Numeric ID of the deployment to update |
| `status` | string | Yes | New deployment status |

#### Example

```json
{
  "action": "create",
  "project_id": "my-group/my-project",
  "name": "example_name"
}
```

---

### browse_registry [tier: Free]

Inspect the GitLab Container Registry. Actions: list_repositories (a project's image repositories), get_repository (single repository by ID), list_tags (tags of a repository), get_tag (single tag with manifest digest, size, and timestamps). Related: manage_registry to delete repositories and tags (including regex bulk cleanup).

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `list_repositories` | Free | List a project's container registry repositories |
| `get_repository` | Free | Get a single container repository by its numeric ID |
| `list_tags` | Free | List tags of a container repository |
| `get_tag` | Free | Get a single tag with its manifest digest, size, and timestamps |

#### Parameters

**Action `get_repository`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `repository_id` | integer | Yes | Numeric ID of the container repository (from list_repositories) |

**Action `get_tag`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `repository_id` | integer | Yes | Numeric ID of the container repository (from list_repositories) |
| `tag_name` | string | Yes | Container image tag name (e.g., "latest", "v1.2.0") |

**Action `list_repositories`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `project_id` | string | Yes | Project full path (e.g., 'my-group/my-project') - required by the GraphQL project lookup |
| `after` | string | No | Cursor for the next page (endCursor from a previous response) |
| `first` | integer | No | Max number of items to return (cursor pagination, default 20, max 100) |
| `name` | string | No | Filter repositories by name (substring match) |

**Action `list_tags`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `repository_id` | integer | Yes | Numeric ID of the container repository (from list_repositories) |
| `after` | string | No | Cursor for the next page (endCursor from a previous response) |
| `first` | integer | No | Max number of items to return (cursor pagination, default 20, max 100) |
| `name` | string | No | Filter tags by name (substring match) |

#### Example

```json
{
  "action": "list_repositories",
  "project_id": "my-group/my-project"
}
```

---

### manage_registry [tier: Free]

Delete GitLab Container Registry repositories and tags. Actions: delete_repository (remove a whole repository), delete_tag (remove one tag), delete_tags_bulk (regex cleanup with keep_n/older_than retention - destructive). Related: browse_registry to inspect before deleting.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `delete_repository` | Free | Delete a container repository (queued as a background operation) |
| `delete_tag` | Free | Delete a single tag from a container repository |
| `delete_tags_bulk` | Free | Bulk-delete tags by regex with optional retention rules. Destructive and irreversible. Tags are resolved client-side (regex match, keep the newest keep_n, drop only those older than older_than) and then deleted. Always pair name_regex_delete with keep_n and/or older_than to avoid deleting more than intended. Regex compilation and matching each have a 1-second deadline in an isolated worker; failure deletes no tags. At most two bulk cleanup selections can run per server process; retry if capacity is exhausted. |

#### Parameters

**Common** (all actions):

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `repository_id` | integer | Yes | Numeric ID of the container repository (from browse_registry list_repositories) |

**Action `delete_tag`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `tag_name` | string | Yes | Container image tag name to delete |

**Action `delete_tags_bulk`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `name_regex_delete` | string | Yes | RE2 regex for tag names to delete, max 500 characters and 1000 compiled instructions. No lookaround or backreferences (e.g., ".*" for all, "^v.+" for version tags). |
| `keep_n` | integer | No | Keep the N most recently created matching tags |
| `name_regex_keep` | string | No | RE2 regex for tag names to always keep, with the same limits as name_regex_delete (takes precedence over name_regex_delete) |
| `older_than` | string | No | Only delete tags created longer ago than this duration (e.g., "7d", "12h") |

#### Example

```json
{
  "action": "delete_repository",
  "repository_id": "123"
}
```

---

### browse_access_tokens [tier: Free]

Inspect access tokens (CI/automation credentials). Actions: list_personal (the current user's PATs; admins may filter by user_id), list_project / list_group (a project's or group's tokens), get (a single token by ID - pass project_id or group_id for project/group tokens, neither for personal). Related: manage_access_token to create, rotate, or revoke.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `list_personal` | Free | List personal access tokens for the current user (admins may filter by user_id) |
| `list_project` | Free | List a project access tokens |
| `list_group` | Free | List a group access tokens |
| `get` | Free | Get a single access token by ID. Pass project_id for a project token, group_id for a group token, or neither for a personal token. |

#### Parameters

**Action `get`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `token_id` | integer | Yes | Numeric access-token ID (from a list action). |
| `group_id` | string | No | Set for a group access token. |
| `project_id` | string | No | Set for a project access token. |

**Action `list_group`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `group_id` | string | Yes | Group ID or URL-encoded path (e.g. 'my-group' or '42'). |
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `page` | integer | No | Page number |
| `state` | string | No | Filter by token state. |

**Action `list_personal`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `page` | integer | No | Page number |
| `revoked` | boolean | No | Filter by revoked state. |
| `search` | string | No | Filter by token name substring. |
| `state` | string | No | Filter by token state. |
| `user_id` | integer | No | Admin only: list PATs belonging to this user ID. |

**Action `list_project`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `project_id` | string | Yes | Project ID or URL-encoded path (e.g. 'group/project' or '123'). |
| `page` | integer | No | Page number |
| `state` | string | No | Filter by token state. |

#### Example

```json
{
  "action": "list_personal",
  "per_page": 10
}
```

---

### manage_access_token [tier: Free]

Create, rotate, or revoke access tokens. Actions: create_project / create_group (issue a new token with name + scopes, returns the value once), rotate (revoke the old token and return a new value), revoke (delete a token permanently). For rotate/revoke pass project_id or group_id for project/group tokens, neither for personal. Related: browse_access_tokens to discover token IDs.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `create_project` | Free | Create a project access token (returns the value once) |
| `create_group` | Free | Create a group access token (returns the value once) |
| `rotate` | Free | Rotate a token: revoke the old one and return a new value. Pass project_id for a project token, group_id for a group token, or neither for a personal token. |
| `revoke` | Free | Revoke a token permanently. Pass project_id for a project token, group_id for a group token, or neither for a personal token. |

#### Parameters

**Action `create_group`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `group_id` | string | Yes | Group ID or URL-encoded path (e.g. 'my-group' or '42'). |
| `name` | string | Yes | Human-readable token name. |
| `scopes` | string[] | Yes | Token scopes, e.g. ['api'], ['read_repository','write_repository']. At least one required. |
| `access_level` | number | No | Access level: 10 Guest, 20 Reporter, 30 Developer, 40 Maintainer, 50 Owner. |
| `expires_at` | string | No | Expiry date in YYYY-MM-DD format (e.g. "2026-12-31"). |

**Action `create_project`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `name` | string | Yes | Human-readable token name. |
| `project_id` | string | Yes | Project ID or URL-encoded path (e.g. 'group/project' or '123'). |
| `scopes` | string[] | Yes | Token scopes, e.g. ['api'], ['read_repository','write_repository']. At least one required. |
| `access_level` | number | No | Access level: 10 Guest, 20 Reporter, 30 Developer, 40 Maintainer, 50 Owner. |
| `expires_at` | string | No | Expiry date in YYYY-MM-DD format (e.g. "2026-12-31"). |

**Action `revoke`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `token_id` | integer | Yes | Numeric access-token ID (from a list action). |
| `group_id` | string | No | Set for a group access token. |
| `project_id` | string | No | Set for a project access token. |

**Action `rotate`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `token_id` | integer | Yes | Numeric access-token ID (from a list action). |
| `expires_at` | string | No | Expiry date in YYYY-MM-DD format (e.g. "2026-12-31"). |
| `group_id` | string | No | Set for a group access token. |
| `project_id` | string | No | Set for a project access token. |

#### Example

```json
{
  "action": "create_project",
  "project_id": "my-group/my-project",
  "name": "example_name",
  "scopes": []
}
```

---

### browse_runners [tier: Free]

Inspect CI runners. Actions: list_all (every runner on the instance - admin), list_owned (the current user's runners), list_project / list_group (runners available to a project/group), get (single runner by ID), list_jobs (jobs a runner has executed). Related: manage_runner to register, update, pause/resume, or delete runners.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `list_all` | Free | List all runners on the instance (requires admin / elevated access) |
| `list_owned` | Free | List runners owned by the current user |
| `list_project` | Free | List runners available to a project |
| `list_group` | Free | List runners available to a group |
| `get` | Free | Get a single runner by its numeric ID |
| `list_jobs` | Free | List jobs that have run on a runner |

#### Parameters

**Action `get`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `runner_id` | integer | Yes | Numeric ID of the runner (from a list action); expanded to a global ID internally |

**Action `list_all`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `after` | string | No | Cursor for the next page (endCursor) |
| `first` | integer | No | Max items to return (cursor pagination, default 20, max 100) |
| `paused` | boolean | No | Filter by paused state |
| `search` | string | No | Filter by description/token substring |
| `status` | string | No | Filter by runner status |
| `tag_list` | string[] | No | Filter by runners that have ALL of these tags |
| `type` | string | No | Filter by runner type |

**Action `list_group`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `group_id` | string | Yes | Group full path (e.g., 'my-group' or 'my-group/sub') - required by the GraphQL group lookup |
| `after` | string | No | Cursor for the next page (endCursor) |
| `first` | integer | No | Max items to return (cursor pagination, default 20, max 100) |
| `paused` | boolean | No | Filter by paused state |
| `search` | string | No | Filter by description/token substring |
| `status` | string | No | Filter by runner status |
| `tag_list` | string[] | No | Filter by runners that have ALL of these tags |
| `type` | string | No | Filter by runner type |

**Action `list_jobs`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `runner_id` | integer | Yes | Numeric ID of the runner (from a list action); expanded to a global ID internally |
| `after` | string | No | Cursor for the next page (endCursor) |
| `first` | integer | No | Max items to return (cursor pagination, default 20, max 100) |
| `statuses` | string[] | No | Filter jobs by one or more statuses (e.g. ["FAILED", "CANCELED"]) |

**Action `list_owned`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `after` | string | No | Cursor for the next page (endCursor) |
| `first` | integer | No | Max items to return (cursor pagination, default 20, max 100) |
| `paused` | boolean | No | Filter by paused state |
| `search` | string | No | Filter by description/token substring |
| `status` | string | No | Filter by runner status |
| `tag_list` | string[] | No | Filter by runners that have ALL of these tags |
| `type` | string | No | Filter by runner type |

**Action `list_project`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `project_id` | string | Yes | Project full path (e.g., 'my-group/my-project') - required by the GraphQL project lookup |
| `after` | string | No | Cursor for the next page (endCursor) |
| `first` | integer | No | Max items to return (cursor pagination, default 20, max 100) |
| `paused` | boolean | No | Filter by paused state |
| `search` | string | No | Filter by description/token substring |
| `status` | string | No | Filter by runner status |
| `tag_list` | string[] | No | Filter by runners that have ALL of these tags |
| `type` | string | No | Filter by runner type |

#### Example

```json
{
  "action": "list_all"
}
```

---

### manage_runner [tier: Free]

Register and control CI runners. Actions: create_authentication_token (register a runner, GitLab 16+, returns a one-time token), update (settings), pause/resume (toggle job pickup), delete, reset_authentication_token (rotate the token). Related: browse_runners to discover runners.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `create_authentication_token` | Free | Create a new runner and return its one-time authentication token (GitLab 16+ flow). For GROUP_TYPE pass group_id; for PROJECT_TYPE pass project_id. |
| `update` | Free | Update a runner's settings |
| `pause` | Free | Pause a runner (stops it picking up new jobs) |
| `resume` | Free | Resume a paused runner |
| `delete` | Free | Delete a runner permanently |
| `reset_authentication_token` | Free | Rotate the runner authentication token, returning the new value |

#### Parameters

**Action `create_authentication_token`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `runner_type` | string | Yes | Runner scope. INSTANCE_TYPE needs admin; GROUP_TYPE/PROJECT_TYPE need the namespace |
| `access_level` | string | No | Access level: NOT_PROTECTED or REF_PROTECTED (protected refs only) |
| `description` | string | No | Runner description |
| `group_id` | string | No | Group full path for a group runner (e.g., 'my-group') |
| `locked` | boolean | No | Lock the runner to its current projects |
| `maintenance_note` | string | No | Free-form maintenance note (Markdown) |
| `maximum_timeout` | integer | No | Maximum job timeout in seconds |
| `paused` | boolean | No | Whether the runner is paused (ignores new jobs) |
| `project_id` | string | No | Project full path for a project runner (e.g., 'my-group/my-project') |
| `run_untagged` | boolean | No | Allow running untagged jobs |
| `tag_list` | string[] | No | Tags that determine which jobs run |

**Action `delete`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `runner_id` | integer | Yes | Numeric ID of the runner (from browse_runners); expanded to a global ID internally |

**Action `pause`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `runner_id` | integer | Yes | Numeric ID of the runner (from browse_runners); expanded to a global ID internally |

**Action `reset_authentication_token`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `runner_id` | integer | Yes | Numeric ID of the runner (from browse_runners); expanded to a global ID internally |

**Action `resume`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `runner_id` | integer | Yes | Numeric ID of the runner (from browse_runners); expanded to a global ID internally |

**Action `update`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `runner_id` | integer | Yes | Numeric ID of the runner (from browse_runners); expanded to a global ID internally |
| `access_level` | string | No | Access level: NOT_PROTECTED or REF_PROTECTED (protected refs only) |
| `description` | string | No | Runner description |
| `locked` | boolean | No | Lock the runner to its current projects |
| `maintenance_note` | string | No | Free-form maintenance note (Markdown) |
| `maximum_timeout` | integer | No | Maximum job timeout in seconds |
| `paused` | boolean | No | Whether the runner is paused (ignores new jobs) |
| `run_untagged` | boolean | No | Allow running untagged jobs |
| `tag_list` | string[] | No | Tags that determine which jobs run |

#### Example

```json
{
  "action": "create_authentication_token",
  "runner_type": "INSTANCE_TYPE"
}
```

---

### browse_audit_events [tier: Premium]

Inspect audit events: the immutable record of who did what, when. Actions: list_instance (instance-wide, admin-only), list_group / list_project (a group or project audit trail), get (a single event by ID - pass project_id or group_id for group/project events, neither for an instance event). Premium/Ultimate feature; there is no write counterpart because audit events cannot be modified.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `list_instance` | Premium | List instance-wide audit events (requires admin; Premium+) |
| `list_group` | Premium | List a group audit events (Premium+, group owner/admin) |
| `list_project` | Premium | List a project audit events (Premium+, project owner/admin) |
| `get` | Premium | Get a single audit event by ID. Pass project_id for a project event, group_id for a group event, or neither for an instance event (admin). |

#### Parameters

**Action `get`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `audit_event_id` | integer | Yes | Numeric audit-event ID (from a list action). |
| `group_id` | string | No | Set for a group audit event. |
| `project_id` | string | No | Set for a project audit event. |

**Action `list_group`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `group_id` | string | Yes | Group ID or URL-encoded path (e.g. 'my-group' or '42'). |
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `created_after` | string | No | Return events created on or after this date (YYYY-MM-DD). |
| `created_before` | string | No | Return events created on or before this date (YYYY-MM-DD). |
| `page` | integer | No | Page number |

**Action `list_instance`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `created_after` | string | No | Return events created on or after this date (YYYY-MM-DD). |
| `created_before` | string | No | Return events created on or before this date (YYYY-MM-DD). |
| `entity_id` | integer | No | Filter by the numeric ID of the entity (used with entity_type). |
| `entity_type` | string | No | Filter by entity type, e.g. 'User', 'Group', 'Project', 'Key'. |
| `page` | integer | No | Page number |

**Action `list_project`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `per_page` | integer | Yes | Number of items per page (default: 20, max: 100) |
| `project_id` | string | Yes | Project ID or URL-encoded path (e.g. 'group/project' or '123'). |
| `created_after` | string | No | Return events created on or after this date (YYYY-MM-DD). |
| `created_before` | string | No | Return events created on or before this date (YYYY-MM-DD). |
| `page` | integer | No | Page number |

#### Example

```json
{
  "action": "list_instance",
  "per_page": 10
}
```

---

### browse_vulnerabilities [tier: Ultimate]

Inspect security vulnerabilities (Ultimate). Actions: list (a project, a group, or the whole instance when neither id is given; filter by state, severity, report_type), get (a single vulnerability by ID with full detail). Related: manage_vulnerability to triage findings, override their severity or create linked issues.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `list` | Ultimate | List vulnerabilities. Pass project_id for a project, group_id for a group, or neither for an instance-wide view (admin). |
| `get` | Ultimate | Get a single vulnerability by its numeric ID. |

#### Parameters

**Action `get`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `vulnerability_id` | integer | Yes | Numeric vulnerability ID (from a list action); expanded to a global ID internally. |

**Action `list`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `after` | string | No | Cursor for the next page (endCursor). |
| `first` | integer | No | Max items to return (cursor pagination, default 20, max 100). |
| `group_id` | string | No | Group full path or ID to scope the list. |
| `project_id` | string | No | Project full path or ID to scope the list. |
| `report_type` | string[] | No | Filter by scanner report type(s). |
| `severity` | string[] | No | Filter by severity level(s). |
| `sort` | string | No | Sort order (default: severity_desc). |
| `state` | string[] | No | Filter by vulnerability state(s). |

#### Example

```json
{
  "action": "list"
}
```

---

### manage_vulnerability [tier: Ultimate]

Triage vulnerabilities (Ultimate). Actions: dismiss (with optional dismissal_reason + comment), confirm (genuine finding), resolve (fixed), revert (back to detected), update_severity (override the severity with a required comment), create_issue (a confidential issue in project_id linked to the finding; never retried, a failure names the issue that may exist). Related: browse_vulnerabilities to discover vulnerability IDs.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `dismiss` | Ultimate | Dismiss a vulnerability (e.g. false positive), optionally with a reason and comment |
| `confirm` | Ultimate | Confirm a vulnerability as a genuine finding |
| `resolve` | Ultimate | Mark a vulnerability as resolved |
| `revert` | Ultimate | Revert a vulnerability back to the detected state (un-dismiss / un-resolve) |
| `update_severity` | Ultimate | Override the severity of a vulnerability; GitLab records the reason on it |
| `create_issue` | Ultimate | Create a confidential issue in a project and link it to the vulnerability. GitLab gives the issue a generic title, so the finding details stay out of it |

#### Parameters

**Common** (all actions):

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `vulnerability_id` | integer | Yes | Numeric vulnerability ID (from a list action); expanded to a global ID internally. |

**Action `create_issue`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `project_id` | string | Yes | Project to create the issue in (path or ID). It may differ from the vulnerability's project. |

**Action `dismiss`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `comment` | string | No | Free-text justification for the dismissal. |
| `dismissal_reason` | string | No | Structured dismissal reason. |

**Action `update_severity`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `comment` | string | Yes | Why the severity changes (required, at most 50,000 characters). |
| `severity` | string | Yes | New severity of the vulnerability. |

#### Example

```json
{
  "action": "dismiss",
  "vulnerability_id": "123"
}
```

---

### manage_scan_profile [tier: Ultimate]

Configure security scanning of a project (Ultimate). Actions: attach (add GitLab's default scan profile of a scan type to one project; other profiles of that type stay unless replace_existing is set; returns the project's profiles as GitLab holds them). Related: browse_vulnerabilities for findings.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `attach` | Ultimate | Attach GitLab's default scan profile of a scan type to one project and report the project's profiles afterwards |

#### Parameters

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `project_id` | string | Yes | Project ID or path (e.g., "group/project" or "123"). |
| `replace_existing` | boolean | Yes | Remove the project's other profiles of the same scan type. Default false: they stay attached next to the new one. |
| `scan_type` | string | Yes | Scan type whose GitLab-provided profile to attach (GitLab's default for that type). |

#### Example

```json
{
  "action": "attach",
  "project_id": "my-group/my-project",
  "scan_type": "sast",
  "replace_existing": true
}
```

---

### browse_duo_sessions [tier: Free]

Discover and inspect GitLab Duo sessions. Actions: agents_and_flows (project catalog and foundational agents; keep paging even after an empty filtered page), list (your sessions, optionally in a project), get (progress, pending input, latest answer and created objects). Reads do not start Duo or consume execution credits. Related: manage_duo_session.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `agents_and_flows` | Free | Discover configured agents, flows and foundational agents |
| `list` | Free | List your sessions with project provenance and cursor pagination |
| `get` | Free | Read session progress, pending input, latest answer and created objects |

#### Parameters

**Action `agents_and_flows`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `first` | integer | Yes | Page size, default 20, maximum 100 |
| `project_id` | string | Yes | Project ID or full path |
| `after` | string | No | Opaque cursor from the preceding page |
| `item_type` | string | No | Return only this catalog item type |

**Action `get`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `workflow_id` | string | Yes | Duo workflow ID returned by session discovery or start |

**Action `list`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `first` | integer | Yes | Page size, default 20, maximum 100 |
| `after` | string | No | Opaque cursor from the preceding page |
| `project_id` | string | No | Project ID or full path |

#### Example

```json
{
  "action": "agents_and_flows",
  "project_id": "my-group/my-project",
  "first": 10
}
```

---

### manage_duo_session [tier: Free]

Run GitLab Duo asynchronously in CI. Actions: start (select an enabled flow, configured consumer or foundational agent discovered in the project), send_input (answer, approve or reject a waiting session after its CI job finishes). Both actions can change repositories, create objects and consume credits. Execute only when the user requested the operation. Never automatically replay a timed-out or disconnected command; inspect sessions first.

#### Actions

| Action | Tier | Description |
|--------|------|-------------|
| `start` | Free | Start a real asynchronous Duo CI session that can change GitLab and consume credits |
| `send_input` | Free | Answer, approve or reject a waiting session; schedules another CI job and can consume credits |

#### Parameters

**Action `send_input`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `human_approval` | boolean | Yes | True approves a pending action; false sends an answer or rejection |
| `workflow_id` | string | Yes | Duo workflow ID returned by session discovery or start |
| `human_message` | string | No | Answer or rejection feedback, maximum 2000 Unicode characters; omit when approving |

**Action `start`**:

| Parameter | Type | Required | Description |
|-----------|------|----------|-------------|
| `goal` | string | Yes | Goal; fix_pipeline/v1 and code_review/v1 require the target pipeline or merge request URL |
| `project_id` | string | Yes | Project ID or full path |
| `agent` | string | No | Foundational agent reference returned by discovery; GitLab Duo itself is not startable |
| `consumer_id` | string | No | Configured catalog consumer ID returned by discovery, not a catalog item ID |
| `flow` | string | No | Enabled foundational flow reference returned by discovery |

#### Example

```json
{
  "action": "start",
  "project_id": "my-group/my-project",
  "goal": "https://gitlab.example.com/my-group/my-project/-/pipelines/123",
  "flow": "fix_pipeline/v1"
}
```

---

