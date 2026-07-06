# Hermes Dashboard

Hermes Dashboard is an open-source control plane for Hermes-backed agentic
workflows. It packages the reusable dashboard framework, Hermes Bridge proxy,
connector normalization, and coding-agent reference app without private
single-user integrations.

The durable source of truth is dashboard state, not chat transcripts. Slack,
Discord, GitHub comments, and the browser UI all normalize into typed commands,
tasks, approvals, audit records, and Hermes action envelopes.

## What Is Included

- `apps/api`: Bun HTTP API for dashboard state, Hermes context/actions, connector
  intake, and coding-agent endpoints.
- `apps/web`: compact operator dashboard for Hermes Bridge, task pickup, issue
  triage, Slack/Discord command testing, and plugin panels.
- `packages/contracts`: stable dashboard, app manifest, Hermes action, and
  connector command contracts.
- `packages/connectors`: Slack and Discord message normalizers.
- `packages/integrations`: Hermes, Hermes Bridge, plugin registry, and
  coding-agent lifecycle/guardrail logic.
- `packages/storage`: local JSON store for development and fixture-backed demos.
- `scripts/`: 508 Devkit-style dev, test, typecheck, port, and archive entrypoints.

## Quick Start

```sh
bun install --frozen-lockfile --ignore-scripts --minimum-release-age=604800
scripts/dev.sh
```

Then open the dashboard URL printed by the dev script.

## Verify

```sh
bun test
bun run check
```

## Runtime Model

```text
Slack / Discord / GitHub / Dashboard
  -> connector command or deterministic endpoint
  -> typed dashboard task/action/audit record
  -> Hermes Bridge or worker execution
  -> typed lifecycle events and PR/status updates
  -> dashboard and connector rendering
```

Hermes-facing endpoints:

- `GET /api/hermes/context`
- `GET /api/hermes/capabilities`
- `POST /api/hermes/events`
- `POST /api/hermes/actions`
- `GET /api/hermes/bridge/status`
- `POST /api/hermes/bridge/runs`
- `GET /api/hermes/bridge/runs/:id`
- `GET /api/hermes/bridge/runs/:id/events`
- `POST /api/hermes/bridge/runs/:id/approval`
- `POST /api/hermes/bridge/runs/:id/stop`

Coding-agent endpoints:

- `GET /api/apps/coding-agent/tasks`
- `POST /api/apps/coding-agent/tasks`
- `POST /api/apps/coding-agent/intake-plan`
- `POST /api/apps/coding-agent/queue-plan`
- `POST /api/apps/coding-agent/pr-pickup`
- `POST /api/apps/coding-agent/issue-triage`
- `POST /api/apps/coding-agent/coordination`
- `POST /api/apps/coding-agent/control`
- `POST /api/apps/coding-agent/queue`
- `POST /api/apps/coding-agent/pr-status`
- `POST /api/apps/coding-agent/reconcile`
- `POST /api/apps/coding-agent/pr-maintenance`
- `POST /api/apps/coding-agent/risk-review`
- `POST /api/apps/coding-agent/signals`
- `POST /api/apps/coding-agent/findings`
- `POST /api/apps/coding-agent/regression-memory`
- `POST /api/apps/coding-agent/goal-mutations`
- `POST /api/apps/coding-agent/archive`

Connector endpoints:

- `POST /api/connectors/slack/events`
- `POST /api/connectors/discord/messages`
- `GET /api/connectors/commands`

## Coding-Agent Guardrails

The reference coding agent ships deterministic contracts for:

- one task, one worktree lifecycle metadata
- PR pickup with allowlists and trusted actor checks
- GitHub issue triage that treats issue prose as untrusted input
- risk classification for code, schema, infra, auth, money, privacy, and
  destructive changes
- approval-gated PR maintenance side effects
- PR polling, failed-check/review signal ingestion, and regression memory
- startup reconciliation for orphaned or stale running tasks
- dry-run goal mutations for GitHub issues, Hermes memory, connector messages,
  and follow-up coding tasks

Provider writes are deliberately separated from discovery and planning. The
worker reads GitHub with `gh api`, posts typed state to the dashboard, and only
dispatches Hermes actions through approved contracts.

## Configuration

Useful environment variables:

- `HERMES_DASHBOARD_API_TOKEN`: optional bearer token for `/api/hermes/*`.
- `HERMES_BRIDGE_URL`: Hermes Bridge/API server base URL.
- `HERMES_BRIDGE_PASSWORD`: Bridge password/API key.
- `HERMES_BRIDGE_SESSION_KEY`: long-lived Hermes memory/session key.
- `CODING_AGENT_ALLOWED_REPOS`: comma-separated GitHub repo allowlist.
- `CODING_AGENT_BRANCH_PREFIX`: branch prefix for managed task branches.
- `CODING_AGENT_PR_PICKUP_ENABLED`: enable GitHub comment pickup scanning.
- `CODING_AGENT_ISSUE_TRIAGE_ENABLED`: enable open issue triage scanning.
- `CODING_AGENT_PR_POLL_ENABLED`: enable managed PR polling.
- `CODING_AGENT_RECONCILE_ENABLED`: enable startup reconciliation.

## Non-Goals

This public repo does not include private apps, personal deployment inventory,
provider credentials, private memories, or app-specific data models. Build those
as downstream plugins that consume the contracts here.

## Documentation

- [Architecture](ARCHITECTURE.md)
- [Development](DEVELOPMENT.md)
- [Contributing](CONTRIBUTING.md)
- [Security](SECURITY.md)
- [Supply Chain Policy](docs/supply-chain.md)
