---
title: MCP Transport Modes Guide
description: "Choose the right transport mode for GitLab MCP Server. Compare stdio for CLI tools and desktop apps with StreamableHTTP for remote and shared access; both serve MCP 2025 and 2026-07-28 clients."
head:
  - - meta
    - name: keywords
      content: gitlab mcp transport, stdio, StreamableHTTP, http mode, mcp server transport, mcp 2026-07-28
---

# MCP Transport Modes Guide

The server automatically selects the appropriate transport mode based on configuration.

## Automatic Mode Selection

| Configuration | Transport Mode | Endpoints | Use Case |
|--------------|----------------|-----------|----------|
| `PORT` env var present | HTTP | `/mcp` (and `/`) | Web clients, HTTP-based MCP |
| No `PORT` env var | stdio | N/A | CLI tools, direct MCP |
| `stdio` argument | stdio (forced) | N/A | Override PORT when set |

## HTTP Mode

When `PORT` is set, the server starts an Express HTTP server with one StreamableHTTP endpoint at `/mcp`, also mounted at `/` for clients that connect to the server root (such as Claude custom connectors).

The endpoint serves both protocol generations:

- **MCP 2025** clients open a session with `initialize` and keep it with the `Mcp-Session-Id` header. The session's GET stream carries `tools/list_changed` when the tools change.
- **MCP 2026-07-28** clients send every request with its own envelope and no session. Each request is answered on its own, and the client hears of tool list changes on the `subscriptions/listen` stream it opens.

Features:
- Supports TLS termination (direct or via reverse proxy)
- With a static token, several instances can run behind a load balancer: 2026-07-28 requests need no session affinity, MCP 2025 sessions do. An OAuth server runs as [a single instance](/guide/configuration#session-storage)

The HTTP+SSE transport of the 2024-11-05 protocol (`/sse` and `/messages`) is not served. Changing the URL to `/mcp` is not enough for a client that speaks only HTTP+SSE: configure it to use StreamableHTTP, or upgrade it to a version that supports StreamableHTTP. Clients that support it connect to `/mcp`.

## stdio Mode

Direct stdin/stdout communication:

- No HTTP server required
- Optimal for command-line tools
- Lower resource usage
- Used by most desktop MCP clients (Claude Desktop, VS Code, Cursor)

The first message of the connection decides the protocol generation: an `initialize` request opens a 2025 connection, and a 2026-07-28 client starts with its own discovery request.

## Forcing stdio Mode

If `PORT` is set but you need stdio mode:

```bash
npx @structured-world/gitlab-mcp stdio
```

The `stdio` argument overrides the PORT environment variable.
