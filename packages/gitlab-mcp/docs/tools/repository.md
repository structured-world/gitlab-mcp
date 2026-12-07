---
title: Repository Tools
description: "GitLab repository tools — browse files, commits, refs, compare branches, and manage repository content"
head:
  - - meta
    - name: keywords
      content: GitLab repository, files, commits, branches, tags, releases, branch protection, MCP
---

# GitLab Repository Management Tools

File browsing, commits, branches, tags, and repository management.

## Tools Overview

| Tool | Type | Purpose |
|------|------|---------|
| `browse_files` | Query | Directory tree and file content |
| `manage_files` | Command | Create, update, edit in place, upload files |
| `browse_commits` | Query | Commit history, details, diffs |
| `browse_refs` | Query | Branches, tags, protection rules |
| `manage_ref` | Command | Create/delete/protect branches and tags |
| `browse_releases` | Query | Release history and assets |
| `manage_release` | Command | Create releases with assets |

## Files

### browse_files

<!-- @autogen:tool browse_files -->
| Action | Description |
|--------|-------------|
| `tree` | List files and folders in a directory |
| `content` | Read file contents as UTF-8 text or base64 binary, with encoding, byte size and the file version (last_commit_id, blob_id, content_sha256); start_line/end_line read only a line range of a text file |
| `download_attachment` | Download a file attachment from issues/MRs |
<!-- @autogen:end -->

::: code-group

```json [Directory listing]
{
  "action": "tree",
  "project_id": "my-org/api",
  "path": "src/services",
  "recursive": false,
  "per_page": 50
}
```

```json [Read file]
{
  "action": "content",
  "project_id": "my-org/api",
  "file_path": "src/config.ts",
  "ref": "main"
}
```

```json [Read lines]
{
  "action": "content",
  "project_id": "my-org/api",
  "file_path": ".gitlab-ci.yml",
  "ref": "main",
  "start_line": 120,
  "end_line": 180
}
```

```json [Recursive tree]
{
  "action": "tree",
  "project_id": "my-org/api",
  "path": "",
  "recursive": true,
  "per_page": 100
}
```

:::

The `content` action returns `file_path`, `ref`, `content`, `encoding`, `size`,
`content_type`, and the file's version: `last_commit_id` (the last commit that changed
the file at that ref), `blob_id` and `content_sha256`, read from the same response. Pass
`last_commit_id` to `manage_files` as `expected_last_commit_id` (`edit`) or
`last_commit_id` (`single`) so a write is refused if the file changed since it was read,
even after the conversation was summarized. Valid UTF-8 is returned as text with
`encoding: "utf8"`; other bytes
are returned losslessly as base64 with `encoding: "base64"`. Decode `content` using
the declared encoding, regardless of the MIME type. `size` is the original byte
count, including any UTF-8 BOM. Text keeps the existing behavior of removing a
leading UTF-8 BOM. Uploaded attachments still use `download_attachment`, which
always returns base64.

With `start_line` and/or `end_line` (1-based, inclusive), `content` returns only those
lines of a UTF-8 text file: `content` holds them exactly as stored, each with its own
`\n` or `\r\n` ending and no newline added after a last line that has none. The result
adds `start_line`, `end_line` (the last line returned, `null` when none), `total_lines`
and `next_line` (where to continue, `null` at the end of the file), and keeps `size`
and the version fields, so a ranged read can pin a later edit just as a whole read
does. `end_line` alone reads from line 1, `start_line` alone reads to the end of the
file. A range past the end returns empty `content` with `total_lines`. One call returns
at most 2000 lines and 64 KiB; a longer range is cut at a line boundary with
`truncated: true`, and a single line longer than 64 KiB is cut to it on a character
boundary with `line_cut: true`; the rest of that line is not returned by a ranged read,
since `next_line` starts at the following line. A file that is not UTF-8 text is refused for a ranged
read; read it whole to get base64.

### manage_files

<!-- @autogen:tool manage_files -->
| Action | Description |
|--------|-------------|
| `single` | Create or update a single file |
| `batch` | Commit multiple files atomically |
| `edit` | Edit an existing text file in place by replacing exact fragments; returns the unified diff and the new last_commit_id |
| `patch` | Edit several existing text files by exact fragments in one commit; every edit is checked before anything is written, so one invalid edit or changed file commits nothing |
| `upload` | Upload a file as markdown attachment |
<!-- @autogen:end -->

::: code-group

```json [Create/update file]
{
  "action": "single",
  "project_id": "my-org/api",
  "file_path": "src/new-feature.ts",
  "content": "export function newFeature() {\n  return true;\n}",
  "commit_message": "feat: add new feature module",
  "branch": "feature/new"
}
```

```json [Batch commit]
{
  "action": "batch",
  "project_id": "my-org/api",
  "branch": "feature/new",
  "commit_message": "feat: add service module",
  "files": [
    {
      "file_path": "src/service/index.ts",
      "content": "export { Service } from './service';"
    },
    {
      "file_path": "src/service/service.ts",
      "content": "export class Service {}"
    }
  ]
}
```

```json [Edit in place]
{
  "action": "edit",
  "project_id": "my-org/deploy",
  "file_path": "chart/values.yaml",
  "branch": "raise-cpu",
  "start_branch": "main",
  "commit_message": "Raise API CPU limit",
  "expected_last_commit_id": "2695effb5807a22ff3d138d593fd856244e155e7",
  "edits": [{ "old_text": "    cpu: 500m", "new_text": "    cpu: 750m" }],
  "dry_run": true
}
```

```json [Patch several files]
{
  "action": "patch",
  "project_id": "my-org/deploy",
  "branch": "release-1.1",
  "start_branch": "main",
  "commit_message": "Release 1.1",
  "files": [
    {
      "file_path": "chart/Chart.yaml",
      "edits": [{ "old_text": "version: 1.0.0", "new_text": "version: 1.1.0" }]
    },
    {
      "file_path": "chart/values.yaml",
      "expected_last_commit_id": "2695effb5807a22ff3d138d593fd856244e155e7",
      "edits": [{ "old_text": "tag: 1.0.0", "new_text": "tag: 1.1.0" }]
    }
  ]
}
```

:::

#### Editing a file in place

`edit` changes an existing text file without sending it whole: each item of `edits` names
an exact `old_text` and its `new_text`, so unrelated lines cannot be dropped or rewritten.

- Every edit is located in the original file, byte for byte: whitespace, indentation, line
  endings (LF or CRLF), a byte order mark and the final newline stay as they are. An
  `old_text` must occur exactly once unless `replace_all` is set. A missing or ambiguous
  match, overlapping edits and an edit that changes nothing fail the whole call with the
  edit's index, and nothing is committed. Up to 50 edits are applied per call.
- The file is read once where the commit applies: `branch` when it exists, otherwise the
  `start_branch` it is created from (GitLab commits onto an existing branch and refuses a
  different start for it, so `start_branch` is then not sent). If `expected_last_commit_id` is
  given and the file changed since that version, the edit is refused before anything is
  written, with the current `last_commit_id` in the error. A commit id that is not the
  file's own last commit is accepted when the file did not change after it.
- The commit is made with the version just read, so GitLab refuses it if the file changed
  between the read and the write; that refusal is reported as a conflict to read the file
  again.
- `dry_run` returns the unified diff, `blob_id` and `last_commit_id` and commits nothing.
  A commit returns the diff, `replacements` (occurrences replaced per edit), `commit_id`
  and the file's new `last_commit_id`, which the next edit of the same file can pass on.
  A diff over 64 KiB is cut at a hunk boundary and marked `diff_truncated`.
- Missing files, directories, Git LFS pointers, files that are not valid UTF-8 and files
  over 1 MiB (before or after the edit) are refused with a reason; create, delete, move and
  replace such files with `single` or `batch`.

#### Editing several files in one commit

`patch` applies the same exact-fragment edits to up to 20 existing text files and commits
them together, instead of one commit per `edit` call or resending whole files with `batch`.

- Each file is listed once, with its own `edits` and optional `expected_last_commit_id`.
  Every file is read where the commit applies and every edit is checked before anything is
  written; the files, encodings and sizes `edit` refuses are refused here too. If any file
  is refused, nothing is committed and the error lists every refused file with its reason.
- The commit carries the version each file was read at, so GitLab refuses all of it if any
  of those files changed in between; commits to other files that moved the branch meanwhile
  are kept.
- `dry_run` returns each file's diff, `blob_id` and `last_commit_id`. The diffs share one
  64 KiB budget in the order the files are listed; a diff that no longer fits is cut and
  marked `diff_truncated`. A commit returns `commit_id` and each file's diff, `replacements`
  and new `last_commit_id`.

#### Starting a new branch elsewhere

`batch` can start a new `branch` from `start_branch` or from a commit with `start_sha` (not
both), and from the project this one was forked from with `start_project`; a `start_project`
naming the project itself is the same as none. GitLab uses these only to create a branch:
with `overwrite`, a branch that already exists is refused before anything is read, and for a
new one the files are checked in the project and at the commit the branch starts from.

## Commits

### browse_commits

<!-- @autogen:tool browse_commits -->
| Action | Description |
|--------|-------------|
| `list` | Browse commit history |
| `get` | Retrieve commit details |
| `diff` | Get code changes in a commit |
| `comments` | List the comments on a commit, oldest first; an empty list means the requested page has none |
<!-- @autogen:end -->

::: code-group

```json [Recent commits]
{
  "action": "list",
  "project_id": "my-org/api",
  "ref_name": "main",
  "per_page": 10
}
```

```json [By author]
{
  "action": "list",
  "project_id": "my-org/api",
  "author": "alice@example.com",
  "since": "2025-01-01T00:00:00Z",
  "per_page": 20
}
```

```json [Commit diff]
{
  "action": "diff",
  "project_id": "my-org/api",
  "sha": "abc1234",
  "per_page": 20
}
```

```json [Find removed unwraps]
{
  "action": "diff",
  "project_id": "my-org/api",
  "sha": "abc1234",
  "line_patterns": ["\\.unwrap\\(\\)"],
  "side": "removed"
}
```

```json [Commit comments]
{
  "action": "comments",
  "project_id": "my-org/api",
  "sha": "abc1234"
}
```

:::

`diff` takes `line_patterns`, `side`, `context` and `max_matches` as described in
[Diff Line Search](./code-review.md#diff-line-search) and then returns
`{ diffs, not_scanned, _filtered }` with only the matching lines. Without `page`,
every page of the commit's files is searched; with `page`, only that page.

`comments` returns GitLab's commit comments (text, author, time, and the file and line
of a diff comment). An empty list means the commit is readable and the requested page
has no comments (on the first page: none at all); an unknown commit and a project you cannot see fail with GitLab's own reason
(`404 Commit Not Found`, `404 Project Not Found`).

### Commit Filters

| Parameter | Description |
|-----------|-------------|
| `ref_name` | Branch or tag to list commits from |
| `author` | Filter by author name or email |
| `since` / `until` | Date range (ISO 8601) |
| `path` | Only commits affecting this file/directory |
| `all` | Include commits from all branches |

## Branches & Tags

### browse_refs

<!-- @autogen:tool browse_refs -->
| Action | Description |
|--------|-------------|
| `list_branches` | List all repository branches with optional search |
| `get_branch` | Get details of a specific branch |
| `list_tags` | List all repository tags |
| `get_tag` | Get details of a specific tag |
| `list_protected_branches` | List all protected branches with their protection rules |
| `get_protected_branch` | Get protection rules for a specific branch |
| `list_protected_tags` | List all protected tags with their protection rules |
<!-- @autogen:end -->

::: code-group

```json [List branches]
{
  "action": "list_branches",
  "project_id": "my-org/api",
  "search": "feature/"
}
```

```json [List tags]
{
  "action": "list_tags",
  "project_id": "my-org/api",
  "order_by": "version",
  "sort": "desc"
}
```

```json [Protected branches]
{
  "action": "list_protected_branches",
  "project_id": "my-org/api"
}
```

:::

### manage_ref

<!-- @autogen:tool manage_ref -->
| Action | Description |
|--------|-------------|
| `create_branch` | Create a new branch from an existing ref |
| `delete_branch` | Delete a branch from the repository |
| `protect_branch` | Add protection rules to a branch or pattern |
| `unprotect_branch` | Remove protection from a branch |
| `update_branch_protection` | Update protection rules for a branch |
| `create_tag` | Create a new tag in the repository |
| `delete_tag` | Delete a tag from the repository |
| `protect_tag` | Add protection rules to a tag pattern (all tiers) |
| `unprotect_tag` | Remove protection from a tag pattern (all tiers) |
<!-- @autogen:end -->

::: code-group

```json [Create branch]
{
  "action": "create_branch",
  "project_id": "my-org/api",
  "branch": "feature/new",
  "ref": "main"
}
```

```json [Delete branch]
{
  "action": "delete_branch",
  "project_id": "my-org/api",
  "branch": "feature/old"
}
```

```json [Protect branch]
{
  "action": "protect_branch",
  "project_id": "my-org/api",
  "name": "main",
  "push_access_level": 40,
  "merge_access_level": 30
}
```

```json [Create tag]
{
  "action": "create_tag",
  "project_id": "my-org/api",
  "tag_name": "v2.0.0",
  "ref": "main",
  "message": "Release version 2.0.0"
}
```

:::

## Releases

### browse_releases

::: code-group

```json [List releases]
{
  "action": "list",
  "project_id": "my-org/api",
  "per_page": 10
}
```

```json [Get release]
{
  "action": "get",
  "project_id": "my-org/api",
  "tag_name": "v2.0.0"
}
```

:::

### manage_release

::: code-group

```json [Create release]
{
  "action": "create",
  "project_id": "my-org/api",
  "tag_name": "v2.0.0",
  "name": "v2.0.0",
  "description": "## Changes\n- Feature A\n- Bug fix B",
  "milestones": ["v2.0"]
}
```

```json [Add asset]
{
  "action": "create_link",
  "project_id": "my-org/api",
  "tag_name": "v2.0.0",
  "name": "Linux Binary",
  "url": "https://example.com/bin/v2.0.0/app",
  "link_type": "package"
}
```

:::

## Related

- [Developer Prompts](/prompts/by-role/developer)
- [Explore Repo Prompts](/prompts/quick-start/explore-repo)
- [Release Notes Prompts](/prompts/project-management/release-notes)
- [Automate Releases Guide](/guides/automate-releases)
