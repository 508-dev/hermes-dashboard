# Architecture

Hermes Dashboard is a framework and reference implementation for typed,
observable agent workflows. The first public app is the coding agent.

## Goals

- Keep dashboard state as the durable source of truth.
- Put typed contracts at each runtime boundary.
- Keep connector surfaces thin: Slack, Discord, GitHub, and browser controls
  normalize into commands, not hidden workflow state.
- Validate and persist model/tool proposals before side effects.
- Make PR maintenance, issue intake, approvals, and reconciliation auditable.

## Layout

```text
apps/
  api/             Bun HTTP API and Hermes Bridge proxy
  web/             operator dashboard
packages/
  contracts/       dashboard, manifest, Hermes action, connector command shapes
  connectors/      Slack and Discord normalizers
  fixtures/        public development fixture
  integrations/    Hermes, plugin registry, coding-agent core
  storage/         local JSON store for dev/demo state
scripts/           devkit-style local workflow entrypoints
tests/             contract, script, and Playwright tests
```

## Runtime Shape

```text
Connector event
  -> packages/connectors
  -> ConnectorCommand
  -> apps/api deterministic route
  -> packages/integrations/coding-agent
  -> packages/storage app item / audit item
  -> Hermes action or worker follow-up
```

Hermes integration is bidirectional:

- Dashboard-to-Hermes: dashboard-originated `HermesAction` records can dispatch
  to Hermes Bridge. The Bridge password stays server-side.
- Hermes-to-dashboard: Hermes reads `/api/hermes/context`, discovers
  `/api/hermes/capabilities`, and can submit `/api/hermes/actions`.
- Event streaming: the web server proxies Bridge run events without exposing the
  Bridge credential to the browser.

## Coding Agent

The coding-agent core is deterministic JavaScript. It owns:

- task IDs, statuses, and allowed lifecycle transitions
- intake planning and clarification blocking
- duplicate-aware queue planning
- PR pickup consent and author trust checks
- GitHub issue triage with prompt-injection detection
- risk classification and approval gates
- PR maintenance planning
- regression memory and improvement finding synthesis
- startup reconciliation and archival

The core does not execute Git commands directly. Execution belongs to Hermes or
a worker that consumes typed payloads and records outcomes back into the
dashboard.

## Connectors

Slack and Discord support is intentionally normalized before workflow logic:

```text
native event -> ConnectorCommand -> coding-agent payload
```

This keeps channel IDs, threads, messages, and actors as coordination metadata.
Workflow state stays in the dashboard.

## Persistence

The included store is a local JSON file for development and tests. Production
deployments should replace `packages/storage` behind the same functions with a
database, keeping the stored entities structural:

- app items
- connector commands
- Hermes actions/events
- alerts/audit records

## Security Boundary

The repo does not ship Slack request verification, Discord interaction
verification, GitHub App auth, or multi-user authorization. Deployment adapters
should verify provider signatures before calling the local normalized endpoints.
The framework still treats incoming prose as untrusted after authentication.
