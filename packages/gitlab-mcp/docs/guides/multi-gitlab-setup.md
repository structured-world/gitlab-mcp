---
title: Multi-GitLab Setup
description: 'Connect GitLab MCP Server to multiple GitLab instances with work and personal accounts'
head:
  - - meta
    - name: keywords
      content: multiple GitLab instances, context management, presets, OAuth profiles, self-hosted GitLab, MCP
---

# Multi-GitLab Instance Setup Guide

Configure GitLab MCP to work with multiple GitLab instances through the accounts of a connection.

## Overview

Many organizations use multiple GitLab instances: a self-hosted instance for internal projects and GitLab.com for open-source work. Each instance is reached through an account of the connection; a call chooses the account, and with it the instance, in its `account` argument.

**Tools used:** `manage_context`, `update_settings`

## Understanding Context

- **Account** — Which GitLab user on which instance a call runs as
- **Preset** — The account's tool configuration
- **Scope** — Restrict the account's operations to a specific namespace
- **Mode** — Authentication mode (PAT or OAuth)

Preset and scope are settings of each account; they do not change which instance a call reaches.

### View Current Context

> "Show me my current GitLab context"

```json
// manage_context
{
  "action": "show"
}
```

This returns your active host, preset, scope, and authentication mode.

## Setting Up the Instances

### Example Configuration

```bash
# .env file: the company instance, signed in with GITLAB_TOKEN
GITLAB_API_URL=https://gitlab.company.com
GITLAB_TOKEN=glpat-company-token

# GitLab.com: another instance in the instances configuration, with its own token
GITLAB_COM_TOKEN=glpat-personal-token
```

With a static token, every instance other than `GITLAB_API_URL` needs its own `tokenEnv` (here `GITLAB_COM_TOKEN`) in the [instances configuration](/configuration/instances); with OAuth, link the other account with `manage_context link_account`. Each one is then an account of the connection, and `list_accounts` gives the id a call names it by:

```json
// manage_context
{ "action": "list_accounts" }
```

With a static token an account's id is its instance URL, here `https://gitlab.com`; with OAuth it is the opaque id `list_accounts` returns.

## Presets

A preset is the tool configuration of one account, kept for all of its chats.

### List Available Presets

> "What presets are available?"

```json
// manage_context
{
  "action": "list_presets"
}
```

### Choose a Preset

> "Use the `open-source` preset for my GitLab.com account"

```json
// update_settings, as the GitLab.com account (static token): for every chat of that account
{ "set": { "preset": "open-source" }, "account": "https://gitlab.com" }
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
1. Calls run as the company account (the one the connection signed in with)
2. "Show me my open MRs in the backend group"
3. "Review MR !42 in internal/api"
4. Work on internal projects...
```

### Afternoon: Open Source

```
1. "Use my GitLab.com account": calls name it in their `account` argument
2. "List my todos on GitLab.com"
3. "Check pipeline status for my-oss/library"
4. Work on public projects...
```

A call on a project named by its path that lies only in the GitLab.com account's working scope reaches that account without naming it; a project named by its numeric id stays on the company account.

### Back to Internal

```
1. "Back to the company account": calls name the company account in `account`
2. "Continue reviewing internal MRs"
```

Leaving `account` out also reaches the company account, except for a path that lies only in the GitLab.com account's working scope: that call goes to GitLab.com. Name the company account when a call must reach it.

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

### Can't choose a preset

- Verify presets are configured in the server
- Use `list_presets` to see available options
- Check server startup logs for preset loading errors

### The other instance is not offered

- Use `list_accounts` to see the connection's accounts
- With a static token, check the instance's `tokenEnv` and that the variable is set
- With OAuth, link the account with `link_account`
