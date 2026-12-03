---
title: Accounts and Context
description: "How one GitLab MCP connection works with several GitLab accounts and instances, for example a company GitLab and a personal GitLab.com account, how each tool call chooses the account it runs as, and what manage_context shows."
head:
  - - meta
    - name: keywords
      content: multiple accounts, several GitLab instances, link account, account argument, OAuth, static token, manage_context, presets, scope, MCP
---

# Accounts and Context

One connection to GitLab MCP can work with several GitLab accounts, on one instance or on several, for example a company GitLab and a personal GitLab.com account. There is no per-chat state: each tool call says which account it runs as, so chats and threads that share a connection never change each other's work.

## Accounts of a connection

| Mode | First account | More accounts |
|------|---------------|---------------|
| OAuth | The account the connection signed in with | Accounts linked with `link_account`, on any configured instance |
| Static token | `GITLAB_TOKEN` on `GITLAB_API_URL` | Each configured instance with its own token (`tokenEnv`) |

```json
// manage_context: the accounts of this connection
{ "action": "list_accounts" }
```

### Choosing the account of a call

With one account nothing changes: tools take no extra argument. With more than one, every tool except `manage_context` takes an optional `account` argument whose values are the ids `list_accounts` returns:

```json
// browse_merge_requests as the personal account
{ "action": "list", "project_id": "me/side-project", "account": "gitlab:..." }
```

A call without `account` runs as the account the connection signed in with, unless its project or group lies in the working scope of exactly one account and that account is not the signed-in one: then it runs as that account. When the signed-in account's scope contains the target too, or several accounts' scopes do, the call stays on the signed-in account. Routing reads paths only: a project or group named by its numeric id stays on the signed-in account, since which project an id means depends on the instance it is asked on. A call runs on its account's instance, with its permissions, its [account settings](/configuration/settings) and the tools its instance's version and tier offer. An `account` that is not one of the connection's accounts, or that can no longer be used (unlinked, its token removed, its grant revoked), refuses the call with the reason; the call never falls back to another account on its own.

### Linking another account (OAuth)

```json
// manage_context
{ "action": "link_account", "instance": "https://gitlab.com" }
```

The result carries a sign-in link. A client that supports opening links for a server (MCP URL elicitation) may offer to open it for you; you can decline, and the link is returned either way. On MCP 2025 the chat that started linking may receive a completion notification when the account is linked (best effort: it can be missed, for example when the chat has disconnected); on MCP 2026-07-28 the client asks to open the page and learns the answer on the same call. When an account is linked or unlinked, the server sends `tools/list_changed`, since the tools gain or lose the `account` argument, and `list_accounts` shows the change in any case.

In the browser, GitLab first confirms the account this connection signed in with, then you sign in with the account to link. The first step makes sure the person who asked for the link completes it: a link opened by someone else is refused, so nobody can attach their GitLab account to your connection or yours to theirs. The second step completes only in the browser that passed the first, so its sign-in page cannot be passed on either. The link works once and for 10 minutes. Without `instance` the account is linked on the connection's own instance. There the browser is still signed in as your own account after the first step, so the page stops with a continue button: sign out of GitLab in that browser (or switch to the account to link there), then continue in the same browser.

The instance must be configured on the server with its OAuth application (see [Instance Configuration](/configuration/instances)). Linked accounts are kept with the connection's session: they survive a server restart with file or PostgreSQL session storage, refresh their own GitLab tokens, and are removed with the session when the connection signs out or its session expires, their OAuth grants revoked at GitLab. Revoking a grant ends this server's access to the account; it does not sign anyone out of GitLab in their browser. Replaying a completed callback cannot replace a newer account link. Unused grants remain available for revocation if cleanup is temporarily unavailable.

```json
// manage_context: remove a linked account and revoke its OAuth grant
{ "action": "unlink_account", "account": "gitlab:..." }
```

The account the connection signed in with cannot be unlinked. A linked account that can no longer be used can still be unlinked: the account actions run as the connection's own account.

Completing a link stores the account and spends the link together. The commit rejects a
callback whose session or account lease expired or was taken over by another request.
PostgreSQL deployments need matching core and DB package versions; account linking is
unavailable with a backend that lacks atomic link commits or conditional token caching.

### Configured instances (static token)

A server started with a token can work with more instances when the instance configuration names a token for each. `GITLAB_TOKEN` belongs to the server's own instance, the one `GITLAB_API_URL` names (`https://gitlab.com` when it is not set); every other configured instance needs its own `tokenEnv`:

```bash
GITLAB_API_URL=https://git.company.com
GITLAB_TOKEN=glpat-company-token
GITLAB_COM_TOKEN=glpat-gitlab-com-token
```

```yaml
# GITLAB_INSTANCES_FILE
instances:
  - url: https://git.company.com
    label: Company GitLab
  - url: https://gitlab.com
    label: GitLab.com
    tokenEnv: GITLAB_COM_TOKEN
```

`list_accounts` lists the server's own instance and each configured instance whose token variable is set; the instance URL is the account id a call names in `account`. Each instance is reached with its own token only.

See [Multi-Instance Setup](/guide/multi-instance) for configuring the instance list and the sign-in page.

## What manage_context shows

| Action | Effect |
|--------|--------|
| `show` | Current instance, preset, scope and read-only state of the account |
| `whoami` | The account, token scopes and the tools they allow |
| `list_presets` | Available presets |
| `list_accounts` | The accounts of the connection and their ids |
| `link_account` / `unlink_account` | Link another account through the browser, or remove a linked one |

Preset, scope and read-only mode are account settings: change them on the client's settings page, in the connection panel or with `update_settings`, and they apply to every chat of that account. Each linked account has its own. See [Account settings](/configuration/settings).

## Tool availability

The tool list follows the account of the request: its instance's version and tier, the scopes of its token, its settings and its rights in the projects of its working scope (see [The account's rights](/configuration/settings#the-account-s-rights)). When the token's permissions, the settings or the connection state change, the server sends `tools/list_changed` and clients fetch the new list.

The server supports GitLab 16.0 and later. Where an older instance lacks newer API surface, tools fall back to an equivalent it does have; only actions GitLab itself cannot perform there are hidden (and refused if called), for example:

| GitLab Version | Work items |
|----------------|------------|
| 18.1+ | All actions, using namespace-level queries |
| 16.4 - 18.0 | All actions; listing goes through project or group queries, as does lookup by IID where the namespace query is missing |
| 16.0 - 16.3 | All actions except `add_link` / `remove_link` |

Features that depend on a group's tier, such as epics or iterations, are checked per namespace; see [Tier Detection](/advanced/tier-detection).

## Related Documentation

- [Multi-Instance Setup](/guide/multi-instance) - Getting started guide
- [Federation Architecture](/advanced/federation) - Technical deep dive
- [Tier Detection](/advanced/tier-detection) - Namespace tier detection
- [Configuration Reference](/configuration/instances) - Configuration options
