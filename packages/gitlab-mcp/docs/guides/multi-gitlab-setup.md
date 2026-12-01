---
title: Multi-GitLab Setup
description: 'Connect GitLab MCP Server to multiple GitLab instances — profiles for work and personal accounts'
head:
  - - meta
    - name: keywords
      content: multiple GitLab instances, context management, presets, OAuth profiles, self-hosted GitLab, MCP
---

# Multi-GitLab Instance Setup Guide

Configure GitLab MCP to work with multiple GitLab instances using context management and profiles.

## Overview

Many organizations use multiple GitLab instances — a self-hosted instance for internal projects and GitLab.com for open-source work. GitLab MCP supports switching between instances using the context management system.

**Tools used:** `manage_context`

## Understanding Context

The context system manages your current session configuration:

- **Host** — Which GitLab instance you're connected to
- **Preset** — Predefined configuration profiles
- **Scope** — Restrict operations to a specific namespace
- **Mode** — Authentication mode (PAT or OAuth)

### View Current Context

> "Show me my current GitLab context"

```json
// manage_context
{
  "action": "show"
}
```

This returns your active host, preset, scope, and authentication mode.

## Setting Up Presets

Presets are predefined configurations you can switch between. They're configured via environment variables at startup.

### Example Configuration

```bash
# .env file for multiple instances

# Instance 1: Company GitLab (default)
GITLAB_API_URL=https://gitlab.company.com
GITLAB_TOKEN=glpat-company-token

# Instance 2: GitLab.com (via preset)
# Presets are defined in the server configuration
```

### List Available Presets

> "What presets are available?"

```json
// manage_context
{
  "action": "list_presets"
}
```

### Choose a Preset

> "Use the `open-source` preset for GitLab.com work"

```json
// update_settings: for every chat of this account
{ "set": { "preset": "open-source" } }
```

## Scoping to a Namespace

Restrict all operations to a specific group or project. This is useful when working within a team boundary.

### Scope to a Group

> "Focus all operations on the `backend` group"

```json
// update_settings
{ "set": { "scope": "backend", "scopeIncludeSubgroups": true } }
```

All subsequent `browse_*` and `manage_*` operations of the account's chats will be limited to this namespace.

### Scope to a Project

> "Scope to `my-org/api` only"

```json
// update_settings
{ "set": { "scope": "my-org/api" } }
```

Under a project scope the tool list also leaves out what the account's role there does not allow; see [The account's rights](/configuration/settings#the-account-s-rights).

### Work Everywhere Again

```json
// update_settings
{ "set": { "scope": "" } }
```

## Accounts in OAuth Mode

With OAuth, a connection works as the GitLab user who signed in, on that user's instance.
To work as another user or on another instance, link that account with
`manage_context link_account` and name it in a call's `account` argument; see
[Accounts and Context](/advanced/context-switching). Preset and scope are settings of each
account, shared by all its chats.

## Workflow: Switching Between Instances

### Morning: Internal Work

```
1. Context shows company GitLab (default)
2. "Show me my open MRs in the backend group"
3. "Review MR !42 in internal/api"
4. Work on internal projects...
```

### Afternoon: Open Source

```
1. "Switch to the open-source preset"
2. "List my todos on GitLab.com"
3. "Check pipeline status for my-oss/library"
4. Work on public projects...
```

### Back to Internal

```
1. "Switch back to the default preset"
2. "Continue reviewing internal MRs"
```

## Configuration Tips

### Environment Variables

| Variable                     | Purpose                       |
| ---------------------------- | ----------------------------- |
| `GITLAB_API_URL`             | API endpoint for the instance |
| `GITLAB_TOKEN`               | Personal access token         |
| `GITLAB_PROJECT_ID`          | Default project scope         |
| `GITLAB_ALLOWED_PROJECT_IDS` | Restrict to specific projects |

### Security Considerations

- Use different tokens for each instance
- Apply minimum required scopes per token
- Use read-only mode for production instances
- Consider OAuth for multi-user environments

### Self-Hosted Setup

For self-hosted GitLab instances:

```bash
# Corporate instance
GITLAB_API_URL=https://gitlab.internal.company.com
GITLAB_TOKEN=glpat-internal-token

# Additional settings for self-hosted
# TLS verification, custom CA, etc.
```

See the [TLS/HTTPS guide](/advanced/tls) for self-hosted certificate configuration.

## Troubleshooting

### "Not authorized" errors after switching

- Verify the token for the target instance is valid
- Check token scopes match required operations
- Ensure the API URL is correct (base URL without `/api/v4` suffix)

### Scope not applying

- Verify the namespace path is correct
- Check if the namespace is a group vs project
- Use `show` action to confirm current context

### Can't switch presets

- Verify presets are configured in the server
- Use `list_presets` to see available options
- Check server startup logs for preset loading errors
