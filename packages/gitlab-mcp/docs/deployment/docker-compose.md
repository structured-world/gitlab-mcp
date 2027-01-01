---
title: Docker Compose
description: "Deploy GitLab MCP Server with Docker Compose for production: per-user OAuth, sessions that survive restarts, TLS termination, backup and restore, and easy management via CLI."
head:
  - - meta
    - name: keywords
      content: gitlab mcp docker compose, tls termination, production deployment, oauth, session storage, backup restore, self-hosted
---

# Docker Compose Deployment Guide

Production deployment of GitLab MCP with per-user OAuth, persistent sessions and optional HTTPS, managed via a single `docker-compose.yml`. No database is needed.

## When to Use

- Production deployments for a team
- OAuth-enabled servers whose sessions must survive a restart
- Self-contained deployments with easy backup

## Requirements

Docker Compose v2 or podman-compose.

## Quick Start

### 1. Generate Configuration

```bash
npx @structured-world/gitlab-mcp docker init
```

Enable OAuth when prompted. The wizard writes `docker-compose.yml` and `.env`, and keeps
sessions on the data volume. You can also write the files yourself, as shown below.

### 2. Start Services

```bash
cd ~/.config/gitlab-mcp
docker compose up -d
```

### 3. Configure Clients

Clients connect to `OAUTH_ISSUER` (from the `.env` file below) with `/mcp` appended. The
discovery metadata names that URL as the resource, so a client using any other address
rejects the server or receives tokens for a different resource.

For example, Claude Code uses this HTTP configuration:

```json
{
  "mcpServers": {
    "gitlab": {
      "type": "http",
      "url": "https://mcp.example.com/mcp"
    }
  }
}
```

For local testing set `OAUTH_ISSUER=http://localhost:3333` and connect to
`http://localhost:3333/mcp`.

Other clients use different configuration formats. Follow the
[client-specific instructions](/clients/).

## docker-compose.yml

```yaml
services:
  gitlab-mcp:
    image: ghcr.io/structured-world/gitlab-mcp:latest
    restart: unless-stopped
    ports:
      - "3333:3002"
    environment:
      - PORT=3002
      - HOST=0.0.0.0
      # Each user signs in with their own GitLab account. Register a GitLab OAuth
      # application and set OAUTH_CLIENT_ID; see the OAuth guide linked below.
      - OAUTH_ENABLED=true
      # Public URL clients connect to; GitLab redirect URI is <OAUTH_ISSUER>/oauth/callback.
      - OAUTH_ISSUER=${OAUTH_ISSUER}
      - OAUTH_CLIENT_ID=${OAUTH_CLIENT_ID}
      # Only needed for confidential OAuth apps; harmless (empty) for PKCE public apps.
      - OAUTH_CLIENT_SECRET=${OAUTH_CLIENT_SECRET}
      - OAUTH_SESSION_SECRET=${SESSION_SECRET}
      # Sessions survive restarts on the data volume.
      - OAUTH_STORAGE_TYPE=file
      - OAUTH_STORAGE_FILE_PATH=/data/oauth-sessions.json
      - GITLAB_API_URL=${GITLAB_API_URL:-https://gitlab.com}
    volumes:
      - gitlab-mcp-data:/data

volumes:
  gitlab-mcp-data:
```

Run one `gitlab-mcp` container per deployment. The session file belongs to a single
server process, so do not scale the service or share the volume between containers.

## .env File

Create a `.env` file alongside docker-compose.yml:

```bash
# Required
SESSION_SECRET=your_64_char_hex_secret
OAUTH_ISSUER=https://mcp.example.com
OAUTH_CLIENT_ID=your_gitlab_oauth_app_id

# Optional
GITLAB_API_URL=https://gitlab.com
OAUTH_CLIENT_SECRET=your_app_secret   # only for confidential OAuth apps; PKCE public apps omit it
```

Generate a session secret:

```bash
openssl rand -hex 32
```

::: tip OAuth setup
Register a GitLab OAuth application to get `OAUTH_CLIENT_ID`, and serve the server over
HTTPS in production. See [OAuth Authentication](/security/oauth) for the full walkthrough.
For a single static token, use [Docker standalone](/deployment/docker-standalone) instead.
:::

## Management

```bash
# Start
docker compose up -d

# Stop
docker compose down

# View logs
docker compose logs -f gitlab-mcp

# Update to latest
docker compose pull
docker compose up -d

# Delete all sessions and account settings (destructive)
docker compose down -v
docker compose up -d
```

Or use the GitLab MCP CLI:

```bash
gitlab-mcp docker status
gitlab-mcp docker upgrade
gitlab-mcp docker logs -f
```

## Adding GitLab Instances

```bash
gitlab-mcp docker add-instance gitlab.company.com
```

## Backup

The data volume holds the sessions and the account settings. The session file contains
GitLab tokens, so store backups as secrets.

```bash
# Stop the server so the file is complete
docker compose stop gitlab-mcp

# Copy the data out of the container
docker compose cp gitlab-mcp:/data/oauth-sessions.json ./oauth-sessions.backup.json

# Start again
docker compose start gitlab-mcp
```

### Restore

```bash
docker compose stop gitlab-mcp
docker compose cp ./oauth-sessions.backup.json gitlab-mcp:/data/oauth-sessions.json
docker compose run --rm --no-deps --user root --entrypoint chown gitlab-mcp \
  1001:1001 /data/oauth-sessions.json
docker compose start gitlab-mcp
```

Without a backup nothing is lost for good: users sign in again.

## Moving from PostgreSQL

Releases that stored sessions in PostgreSQL used the separate `gitlab-mcp-db` package and
image. Both are discontinued. To move such a deployment:

1. Use the `ghcr.io/structured-world/gitlab-mcp` image and run a single instance.
2. Set `OAUTH_STORAGE_TYPE=file` and mount a volume for the session file, as above.
   Remove `OAUTH_STORAGE_POSTGRESQL_URL` and the migration service.
3. Ask users to sign in again and to set their account settings again. Sessions and
   settings are not copied from the database.

## HTTPS

For production deployments with HTTPS, add a reverse proxy:

```yaml
services:
  nginx:
    image: nginx:alpine
    ports:
      - "443:443"
    volumes:
      - ./nginx.conf:/etc/nginx/conf.d/default.conf
      - ./certs:/etc/nginx/certs
    depends_on:
      - gitlab-mcp
```

Or see [TLS Configuration](/advanced/tls) for native TLS support.

## See Also

- [Docker standalone](/deployment/docker-standalone): simpler setup with a static token
- [OAuth Authentication](/security/oauth)
- [Docker CLI commands](/cli/docker)
