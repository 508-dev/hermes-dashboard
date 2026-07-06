import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

function emptyOverlay() {
  return {
    alerts: [],
    apps: {
      items: []
    },
    connectors: {
      commands: []
    },
    hermes: {
      actions: [],
      events: []
    }
  };
}

export function dashboardStorePath(root) {
  return process.env.DASHBOARD_DATA_FILE ?? join(root, ".data", "dashboard-store.json");
}

async function readOverlay(filePath) {
  try {
    return { ...emptyOverlay(), ...JSON.parse(await readFile(filePath, "utf8")) };
  } catch (error) {
    if (error?.code === "ENOENT") {
      return emptyOverlay();
    }
    throw error;
  }
}

async function writeOverlay(filePath, overlay) {
  await mkdir(dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`;
  await writeFile(tempPath, `${JSON.stringify(overlay, null, 2)}\n`, "utf8");
  await rename(tempPath, filePath);
}

function upsertById(items, item) {
  if (!item?.id) {
    return items;
  }
  const index = items.findIndex((candidate) => candidate.id === item.id);
  if (index === -1) {
    return [item, ...items];
  }
  return items.map((candidate, currentIndex) =>
    currentIndex === index ? { ...candidate, ...item } : candidate
  );
}

function mergeById(baseItems, overlayItems) {
  return overlayItems.reduce((items, item) => upsertById(items, item), baseItems);
}

export function mergeDashboardOverlay(baseDashboard, overlay) {
  return {
    ...baseDashboard,
    alerts: mergeById(baseDashboard.alerts ?? [], overlay.alerts ?? []),
    apps: {
      ...baseDashboard.apps,
      items: mergeById(baseDashboard.apps?.items ?? [], overlay.apps?.items ?? [])
    },
    connectors: {
      ...baseDashboard.connectors,
      commands: mergeById(
        baseDashboard.connectors?.commands ?? [],
        overlay.connectors?.commands ?? []
      )
    },
    hermes: {
      ...baseDashboard.hermes,
      actions: mergeById(baseDashboard.hermes?.actions ?? [], overlay.hermes?.actions ?? []),
      events: mergeById(baseDashboard.hermes?.events ?? [], overlay.hermes?.events ?? [])
    }
  };
}

export async function loadDashboard(baseDashboard, filePath) {
  return mergeDashboardOverlay(baseDashboard, await readOverlay(filePath));
}

export async function listAppItems(filePath, { app, type } = {}) {
  const overlay = await readOverlay(filePath);
  return (overlay.apps.items ?? []).filter(
    (item) => (!app || item.app === app) && (!type || item.type === type)
  );
}

export async function upsertAppItem(filePath, item) {
  const overlay = await readOverlay(filePath);
  const id = item.id ?? `${item.app}:${item.type}:${item.externalId ?? Date.now()}`;
  overlay.apps.items = upsertById(overlay.apps.items ?? [], {
    ...item,
    id,
    ts: item.ts ?? new Date().toISOString()
  });
  await writeOverlay(filePath, overlay);
  return overlay;
}

export async function listConnectorCommands(filePath, { connector, command } = {}) {
  const overlay = await readOverlay(filePath);
  return (overlay.connectors.commands ?? []).filter(
    (item) => (!connector || item.connector === connector) && (!command || item.command === command)
  );
}

export async function upsertConnectorCommand(filePath, command) {
  const overlay = await readOverlay(filePath);
  overlay.connectors.commands = upsertById(overlay.connectors.commands ?? [], command);
  await writeOverlay(filePath, overlay);
  return overlay;
}

export async function upsertHermesEvent(filePath, normalized) {
  const overlay = await readOverlay(filePath);
  if (normalized.alert) {
    overlay.alerts = upsertById(overlay.alerts ?? [], normalized.alert);
  }
  if (normalized.event) {
    overlay.hermes.events = upsertById(overlay.hermes.events ?? [], normalized.event);
  }
  await writeOverlay(filePath, overlay);
  return overlay;
}

export async function upsertHermesAction(filePath, action) {
  const overlay = await readOverlay(filePath);
  overlay.hermes.actions = upsertById(overlay.hermes.actions ?? [], action);
  await writeOverlay(filePath, overlay);
  return overlay;
}

export async function findHermesActionByIdempotencyKey(filePath, idempotencyKey) {
  if (!idempotencyKey) {
    return undefined;
  }
  const overlay = await readOverlay(filePath);
  return overlay.hermes.actions.find((action) => action.idempotencyKey === idempotencyKey);
}

export async function patchHermesAction(filePath, actionId, patch) {
  const overlay = await readOverlay(filePath);
  const existing = overlay.hermes.actions.find((action) => action.id === actionId);
  overlay.hermes.actions = upsertById(overlay.hermes.actions ?? [], {
    ...(existing ?? { id: actionId }),
    ...patch,
    id: actionId,
    updatedAt: patch.updatedAt ?? new Date().toISOString()
  });
  await writeOverlay(filePath, overlay);
  return overlay;
}
