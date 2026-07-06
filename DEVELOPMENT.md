# Development

## Requirements

- Bun 1.3 or newer.
- `python3` for worktree port allocation.

## Setup

```sh
bun install --frozen-lockfile --ignore-scripts --minimum-release-age=604800
```

## Run

```sh
scripts/dev.sh
```

This starts:

- API: `http://127.0.0.1:${API_PORT}`
- Web: `http://127.0.0.1:${WEB_PORT}`

Inside Conductor, `CONDUCTOR_PORT` supplies a ten-port range. Outside
Conductor, ports are derived from the worktree path.

## Useful Commands

```sh
bun test
bun run check
bun run test:e2e
python3 scripts/worktree_ports.py env
scripts/stop-web.sh
scripts/archive-workspace.sh --dry-run
```

## Environment Variables

- `API_PORT`: API port.
- `WEB_PORT`: web port.
- `HERMES_DASHBOARD_API_TOKEN`: optional bearer token for `/api/hermes/*`.
- `HERMES_BRIDGE_URL`: Hermes Bridge/API server URL.
- `HERMES_BRIDGE_PASSWORD`: Hermes Bridge API key/password.
- `HERMES_BRIDGE_SESSION_KEY`: session key sent to Hermes Bridge.
- `DASHBOARD_DATA_FILE`: local JSON store path.
- `CODING_AGENT_ALLOWED_REPOS`: comma-separated repo allowlist.
- `CODING_AGENT_BRANCH_PREFIX`: managed branch prefix.
- `CODING_AGENT_PR_PICKUP_ENABLED`: enable GitHub pickup scanner.
- `CODING_AGENT_ISSUE_TRIAGE_ENABLED`: enable GitHub issue triage scanner.
- `CODING_AGENT_PR_POLL_ENABLED`: enable managed PR polling.
- `CODING_AGENT_RECONCILE_ENABLED`: enable startup reconciliation.

## API Surfaces

- `GET /healthz`
- `GET /api/dashboard`
- `GET /api/apps`
- `GET /api/apps/:appId/items`
- `GET /api/connectors/commands`
- `POST /api/connectors/slack/events`
- `POST /api/connectors/discord/messages`
- `GET /api/hermes/context`
- `GET /api/hermes/capabilities`
- `POST /api/hermes/actions`
- `GET /api/hermes/bridge/status`
- `POST /api/hermes/bridge/runs`
- `GET /api/apps/coding-agent/tasks`
- `POST /api/apps/coding-agent/*`

## Adding A Plugin

1. Add a `dashboard-manifest.json` file with panels, capabilities, and event
   types.
2. Add the manifest to `dashboard.config.yaml`.
3. Keep provider-specific parsing in a package or downstream app.
4. Store cross-plugin state as typed app items or introduce a new contract when
   multiple apps need the same shape.
