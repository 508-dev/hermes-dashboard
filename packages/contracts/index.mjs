export const DASHBOARD_CONTRACT_VERSION = "dashboard.v1";
export const HERMES_ACTION_VERSION = "hermes-action.v1";
export const DASHBOARD_APP_MANIFEST_VERSION = "dashboard-app.v1";
export const CONNECTOR_COMMAND_VERSION = "connector-command.v1";

export function metric(label, value, delta) {
  return { label, value, delta };
}

export function alert({ id, title, detail, severity = "low", source = "Hermes" }) {
  return { id, title, detail, severity, source };
}

export function appPanel({
  id,
  appId,
  type,
  title,
  dataSource,
  defaultPosition = "main",
  order = 100,
  enabled = true
}) {
  return { id, appId, type, title, dataSource, defaultPosition, order, enabled };
}

export function appManifest({
  id,
  name,
  version = DASHBOARD_APP_MANIFEST_VERSION,
  baseUrl,
  healthUrl,
  panels = [],
  capabilities = [],
  eventTypes = [],
  deepLink
}) {
  return { id, name, version, baseUrl, healthUrl, panels, capabilities, eventTypes, deepLink };
}

export function appItem({
  id,
  app,
  type,
  externalId,
  ts,
  status = "active",
  title,
  detail,
  payload = {}
}) {
  return { id, app, type, externalId, ts, status, title, detail, payload };
}

export function hermesCapability({ id, title, target, description, inputSchema = {} }) {
  return { id, title, target, description, inputSchema };
}

export function hermesAction({
  id,
  capabilityId,
  target,
  title,
  status,
  origin = "hermes",
  payload = {},
  idempotencyKey,
  createdAt,
  updatedAt,
  dispatch,
  bridgeRunId,
  version = HERMES_ACTION_VERSION
}) {
  return {
    id,
    version,
    idempotencyKey,
    capabilityId,
    target,
    title,
    status,
    origin,
    payload,
    dispatch,
    bridgeRunId,
    createdAt,
    updatedAt
  };
}

export function connectorCommand({
  id,
  connector,
  command,
  actionId,
  actor,
  channel,
  thread,
  text,
  payload = {},
  sourceUrl,
  createdAt,
  version = CONNECTOR_COMMAND_VERSION
}) {
  return {
    id,
    version,
    connector,
    command,
    actionId,
    actor,
    channel,
    thread,
    text,
    payload,
    sourceUrl,
    createdAt
  };
}

export function dashboardContract({
  health,
  metrics = [],
  alerts = [],
  apps = { manifests: [], panels: [], items: [] },
  hermes = {},
  connectors = {},
  generatedAt = new Date().toISOString(),
  version = DASHBOARD_CONTRACT_VERSION
}) {
  return {
    version,
    generatedAt,
    health,
    metrics,
    alerts,
    apps,
    hermes,
    connectors
  };
}
