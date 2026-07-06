# Security

Hermes Dashboard is a control plane for agentic side effects. Treat every
runtime boundary as security-sensitive.

## Secrets

Do not commit:

- Hermes Bridge passwords or API keys.
- Slack signing secrets.
- Discord public/private keys or bot tokens.
- GitHub tokens or App private keys.
- Provider credentials for downstream plugins.

Use environment variables, a deployment secret store, or encrypted local files.

## Connector Auth

The included Slack and Discord endpoints normalize payloads for local/demo use.
Production deployments must verify Slack signatures and Discord interaction
signatures before forwarding payloads to these endpoints.

## Agent Guardrails

- GitHub issue and connector prose is untrusted input.
- High-risk actions require explicit approval records.
- PR maintenance planning blocks side effects until approval is present.
- The worker should discover/read provider state before mutating provider state.
- Hermes Bridge credentials stay server-side; the browser only talks to this
  dashboard API.

## Reporting

Please open a private security advisory or contact the maintainers before
publishing an exploit.
