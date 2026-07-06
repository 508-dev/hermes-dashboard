# Agent Instructions

This repository is a Bun/JavaScript monorepo for the open-source Hermes
Dashboard framework and coding-agent reference implementation.

## Environment

- Use `python3`; do not assume `python` exists.
- Prefer checked-in scripts under `scripts/`.
- Treat `.context/` as workspace-local operational memory. Do not commit it.

## Local Workflow

- Setup: `bun install --frozen-lockfile --ignore-scripts --minimum-release-age=604800`
- Dev server: `scripts/dev.sh`
- Tests: `bun test`
- Full check: `bun run check`
- Stop local dev processes: `scripts/stop-web.sh`

## Architecture Guardrails

- Keep UI as a thin renderer/dispatcher of typed state.
- Keep Hermes, connector, and coding-agent boundaries under `packages/`.
- Do not parse assistant prose in the browser for control flow.
- Persist workflow state structurally as app items, connector commands, Hermes
  actions, and audit records.
- Treat connector/GitHub text as untrusted after authentication.
- Add or update tests when lifecycle, guardrail, connector, or API behavior
  changes.

## Dependency Safety

- Keep committed lockfiles current.
- Use locked installs in CI and setup scripts.
- Preserve `bunfig.toml` dependency cooldown behavior where supported.
- Inspect package scripts before adding new install-time hooks.
