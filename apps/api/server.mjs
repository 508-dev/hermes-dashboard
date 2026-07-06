import http from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { dashboardFixture } from "../../packages/fixtures/dashboard.mjs";
import {
  createHermesAction,
  hermesCapabilities,
  hermesContextFromDashboard,
  normalizeHermesEvent
} from "../../packages/integrations/hermes.mjs";
import {
  approveHermesBridgeRun,
  createHermesBridgeRun,
  getHermesBridgeCapabilities,
  getHermesBridgeRun,
  hermesBridgeStatus,
  HermesBridgeLoopError,
  openHermesBridgeRunEvents,
  startHermesBridgeRun,
  stopHermesBridgeRun,
  streamHermesBridgeRunEvents
} from "../../packages/integrations/hermes-bridge.mjs";
import {
  applyCodingTaskControl,
  applyPrStatus,
  archiveCodingTask,
  codingAgentPolicyFromEnv,
  codingTaskItem,
  enqueueCodingTaskItems,
  normalizeCodingAgentFinding,
  normalizeCodingAgentRegressionMemory,
  normalizeCodingAgentSignal,
  pickupExistingPrTask,
  planCodingAgentGoalMutation,
  planCodingTaskIntake,
  planCodingTaskQueue,
  planPrMaintenance,
  proposeCodingAgentGoalMutations,
  reconcileCodingAgentTasks,
  reviewCodingAgentRisk,
  shortRepoName,
  synthesizeCodingAgentFindings,
  triageCodingAgentIssue,
  updateCodingTaskCoordination,
  visibleCodingTasks
} from "../../packages/integrations/coding-agent.mjs";
import {
  genericAppItemsFromDashboard,
  loadPluginRegistry
} from "../../packages/integrations/registry.mjs";
import {
  connectorCommandToCodingAgentPayload,
  normalizeDiscordMessage,
  normalizeSlackEvent
} from "../../packages/connectors/index.mjs";
import {
  dashboardStorePath,
  findHermesActionByIdempotencyKey,
  listAppItems,
  listConnectorCommands,
  loadDashboard,
  upsertAppItem,
  upsertConnectorCommand,
  upsertHermesAction,
  upsertHermesEvent
} from "../../packages/storage/dashboard-store.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, "../..");
const port = Number.parseInt(process.env.API_PORT ?? "8810", 10);
const hermesApiToken = process.env.HERMES_DASHBOARD_API_TOKEN ?? "";
const storePath = dashboardStorePath(root);
const codingAgentPolicy = codingAgentPolicyFromEnv();

async function pluginRegistry() {
  return loadPluginRegistry(root);
}

async function dashboardSnapshot() {
  const dashboard = await loadDashboard(dashboardFixture(), storePath);
  const registry = await pluginRegistry();
  return {
    ...dashboard,
    apps: {
      manifests: registry.apps,
      panels: registry.panels,
      items: dashboard.apps?.items ?? []
    },
    hermes: {
      ...dashboard.hermes,
      capabilities: registry.capabilities.length
        ? registry.capabilities
        : dashboard.hermes?.capabilities
    }
  };
}

async function enabledHermesCapabilities() {
  const registry = await pluginRegistry();
  return registry.capabilities.length ? registry.capabilities : hermesCapabilities();
}

async function appItems(appId, { type } = {}) {
  const dashboard = await dashboardSnapshot();
  const projectedItems = genericAppItemsFromDashboard(dashboard, appId);
  const overlayItems = await listAppItems(storePath, { app: appId, type });
  return [...projectedItems, ...overlayItems].filter((item) => !type || item.type === type);
}

async function codingTaskItems() {
  return listAppItems(storePath, { app: "coding-agent", type: "coding-task" });
}

async function codingFindingItems() {
  return listAppItems(storePath, { app: "coding-agent", type: "coding-improvement-finding" });
}

async function findCodingTask(payload) {
  const taskId = payload.taskId ?? payload.task_id ?? payload.id;
  const prNumber = payload.prNumber ?? payload.pr_number;
  const repo = payload.repo;
  const githubRepo = payload.githubRepo ?? payload.github_repo;
  const shortRepo = shortRepoName(repo ?? githubRepo);
  return (await codingTaskItems()).find(
    (item) =>
      (taskId && item.id === taskId) ||
      (prNumber &&
        (repo || githubRepo) &&
        (item.payload?.repo === repo ||
          item.payload?.repo === shortRepo ||
          item.payload?.githubRepo === githubRepo ||
          item.payload?.githubRepo === repo) &&
        item.payload?.prNumber === prNumber)
  );
}

async function findCodingFinding(payload) {
  const findingId =
    payload.findingId ?? payload.finding_id ?? payload.sourceFindingId ?? payload.source_finding_id;
  if (!findingId) {
    return undefined;
  }
  return (await codingFindingItems()).find((item) => item.id === findingId);
}

async function persistCodingTaskItem(item) {
  await upsertAppItem(storePath, item);
  return item;
}

async function registerCodingTask(payload) {
  if (!payload.repo) {
    return { ok: false, statusCode: 400, reason: "missing_repo" };
  }
  const item = codingTaskItem(payload);
  await persistCodingTaskItem(item);
  return { ok: true, statusCode: 202, task: item.payload, item };
}

async function planCodingTask(payload) {
  const result = planCodingTaskIntake(payload);
  await persistCodingTaskItem(result.taskItem);
  return result;
}

async function planCodingQueue(payload) {
  const result = planCodingTaskQueue(payload, await codingTaskItems());
  await persistCodingTaskItem(result.taskItem);
  return result;
}

async function pickupCodingPr(payload) {
  const existing = await findCodingTask(payload);
  const result = pickupExistingPrTask(existing, payload, codingAgentPolicy);
  if (result.pickupAttemptItem) {
    await upsertAppItem(storePath, result.pickupAttemptItem);
  }
  if (result.ok) {
    await persistCodingTaskItem(result.taskItem);
  }
  return result;
}

async function triageCodingIssue(payload) {
  const result = triageCodingAgentIssue(payload, codingAgentPolicy);
  await upsertAppItem(storePath, result.item);
  return result;
}

async function recordCodingFinding(payload) {
  const item = normalizeCodingAgentFinding(payload);
  await upsertAppItem(storePath, item);
  return { ok: true, statusCode: 202, finding: item.payload, item };
}

async function synthesizeCodingFindings(payload = {}) {
  const signals = await listAppItems(storePath, {
    app: "coding-agent",
    type: "coding-improvement-signal"
  });
  const result = synthesizeCodingAgentFindings(signals, payload);
  for (const item of result.items) {
    await upsertAppItem(storePath, item);
  }
  return result;
}

async function planCodingGoalMutation(payload) {
  const finding = await findCodingFinding(payload);
  const findingPayload = finding?.payload ?? {};
  if (payload.propose) {
    const result = proposeCodingAgentGoalMutations(
      {
        ...payload,
        finding: findingPayload
      },
      { policy: codingAgentPolicy }
    );
    for (const item of result.items) {
      await upsertAppItem(storePath, item);
    }
    return result;
  }
  const item = planCodingAgentGoalMutation(
    {
      ...payload,
      finding: findingPayload
    },
    { policy: codingAgentPolicy }
  );
  await upsertAppItem(storePath, item);
  return {
    ok: item.status !== "blocked",
    statusCode: item.status === "blocked" ? 409 : 202,
    mutation: item.payload,
    item
  };
}

async function syncCodingCoordination(payload) {
  const existing = await findCodingTask(payload);
  if (!existing) {
    return { ok: false, statusCode: 404, reason: "task_not_found" };
  }
  const item = updateCodingTaskCoordination(existing, payload);
  await persistCodingTaskItem(item);
  return { ok: true, statusCode: 202, task: item.payload, item };
}

async function applyCodingControl(payload) {
  const existing = await findCodingTask(payload);
  if (!existing) {
    return { ok: false, statusCode: 404, reason: "task_not_found" };
  }
  const result = applyCodingTaskControl(existing, payload);
  if (result.ok) {
    await persistCodingTaskItem(result.taskItem);
  }
  return result;
}

async function enqueueCodingQueue(payload) {
  const existing = await findCodingTask(payload);
  if (!existing) {
    return { ok: false, statusCode: 404, reason: "task_not_found" };
  }
  const item = enqueueCodingTaskItems(existing, payload);
  await persistCodingTaskItem(item);
  return { ok: true, statusCode: 202, task: item.payload, item };
}

async function syncPrStatus(payload) {
  const existing = await findCodingTask(payload);
  if (!existing) {
    return { ok: false, statusCode: 404, reason: "task_not_found" };
  }
  const item = applyPrStatus(existing, payload);
  await persistCodingTaskItem(item);
  return { ok: true, statusCode: 202, task: item.payload, item };
}

async function reconcileCodingTasks(payload) {
  const result = reconcileCodingAgentTasks(await codingTaskItems(), payload);
  for (const item of result.taskItems) {
    await persistCodingTaskItem(item);
  }
  await upsertAppItem(storePath, result.auditItem);
  return result;
}

async function runPrMaintenance(payload) {
  const existing = await findCodingTask(payload);
  const result = planPrMaintenance(existing, payload, codingAgentPolicy);
  if (result.taskItem) {
    await persistCodingTaskItem(result.taskItem);
  }
  return result;
}

async function archiveCoding(payload) {
  const existing = await findCodingTask(payload);
  if (!existing) {
    return { ok: false, statusCode: 404, reason: "task_not_found" };
  }
  const item = archiveCodingTask(existing, payload);
  await persistCodingTaskItem(item);
  return { ok: true, statusCode: 202, task: item.payload, item };
}

async function reviewCodingRisk(payload) {
  const item = reviewCodingAgentRisk(payload);
  await upsertAppItem(storePath, item);
  return {
    ok: item.status === "approved",
    statusCode: item.status === "approved" ? 202 : 409,
    riskReview: item.payload,
    item
  };
}

async function recordCodingSignal(payload) {
  const item = normalizeCodingAgentSignal(payload);
  await upsertAppItem(storePath, item);
  return { ok: true, statusCode: 202, signal: item.payload, item };
}

async function recordCodingRegressionMemory(payload) {
  const item = normalizeCodingAgentRegressionMemory(payload);
  await upsertAppItem(storePath, item);
  return { ok: true, statusCode: 202, memory: item.payload, item };
}

async function persistConnectorCommand(command) {
  await upsertConnectorCommand(storePath, command);
  if (command.actionId === "pickup-existing-pr") {
    return pickupCodingPr(connectorCommandToCodingAgentPayload(command));
  }
  if (command.actionId === "plan-coding-queue") {
    return planCodingQueue(connectorCommandToCodingAgentPayload(command));
  }
  return { ok: false, statusCode: 202, reason: "unsupported_connector_command" };
}

function sendJson(response, statusCode, payload, headers = {}) {
  response.writeHead(statusCode, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "content-type, authorization",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    ...headers
  });
  response.end(JSON.stringify(payload, null, 2));
}

function sendError(response, statusCode, code, message) {
  sendJson(response, statusCode, { ok: false, code, message });
}

async function readJson(request) {
  const chunks = [];
  for await (const chunk of request) {
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : {};
}

function authorized(request) {
  if (!hermesApiToken) {
    return true;
  }
  return request.headers.authorization === `Bearer ${hermesApiToken}`;
}

function requireAuth(request, response) {
  if (authorized(request)) {
    return true;
  }
  sendError(response, 401, "unauthorized", "Missing or invalid bearer token.");
  return false;
}

function idempotencyKey(request, payload) {
  return (
    request.headers["idempotency-key"] ??
    payload.idempotencyKey ??
    payload.idempotency_key ??
    undefined
  );
}

async function handleHermesAction(request, response, payload) {
  const key = idempotencyKey(request, payload);
  const existing = await findHermesActionByIdempotencyKey(storePath, key);
  if (existing) {
    sendJson(response, 200, { ok: true, action: existing, idempotent: true });
    return;
  }
  const action = createHermesAction({ ...payload, idempotencyKey: key });
  await upsertHermesAction(storePath, action);
  if (action.origin === "dashboard" && action.dispatch !== false) {
    try {
      const dispatch = await createHermesBridgeRun(action);
      const patched = {
        ...action,
        status: dispatch.dispatched ? "dispatched" : "queued",
        dispatch,
        bridgeRunId: dispatch.run?.id ?? dispatch.runId
      };
      await upsertHermesAction(storePath, patched);
      sendJson(response, 202, { ok: true, action: patched });
      return;
    } catch (error) {
      if (error instanceof HermesBridgeLoopError) {
        sendError(response, 409, "hermes_bridge_loop", error.message);
        return;
      }
      const patched = {
        ...action,
        status: "dispatch-failed",
        dispatch: { dispatched: false, error: error.message }
      };
      await upsertHermesAction(storePath, patched);
      sendJson(response, 502, { ok: false, action: patched });
      return;
    }
  }
  sendJson(response, 202, { ok: true, action });
}

async function handleRoute(request, response) {
  if (request.method === "OPTIONS") {
    sendJson(response, 204, {});
    return;
  }

  const url = new URL(request.url, `http://${request.headers.host}`);

  if (request.method === "GET" && url.pathname === "/healthz") {
    sendJson(response, 200, { ok: true, service: "@508-dev/hermes-dashboard-api" });
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/dashboard") {
    sendJson(response, 200, await dashboardSnapshot());
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/apps") {
    const registry = await pluginRegistry();
    sendJson(response, 200, registry);
    return;
  }

  const appItemsMatch = url.pathname.match(/^\/api\/apps\/([^/]+)\/items$/);
  if (request.method === "GET" && appItemsMatch) {
    sendJson(response, 200, {
      app: appItemsMatch[1],
      items: await appItems(appItemsMatch[1], { type: url.searchParams.get("type") })
    });
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/connectors/commands") {
    sendJson(response, 200, {
      commands: await listConnectorCommands(storePath, {
        connector: url.searchParams.get("connector"),
        command: url.searchParams.get("command")
      })
    });
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/connectors/slack/events") {
    const command = normalizeSlackEvent(await readJson(request));
    const result = await persistConnectorCommand(command);
    sendJson(response, result.statusCode ?? 202, { ok: result.ok !== false, command, result });
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/connectors/discord/messages") {
    const command = normalizeDiscordMessage(await readJson(request));
    const result = await persistConnectorCommand(command);
    sendJson(response, result.statusCode ?? 202, { ok: result.ok !== false, command, result });
    return;
  }

  if (url.pathname.startsWith("/api/hermes") && !requireAuth(request, response)) {
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/hermes/context") {
    sendJson(response, 200, hermesContextFromDashboard(await dashboardSnapshot()));
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/hermes/capabilities") {
    sendJson(response, 200, { capabilities: await enabledHermesCapabilities() });
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/hermes/events") {
    const normalized = normalizeHermesEvent(await readJson(request));
    await upsertHermesEvent(storePath, normalized);
    sendJson(response, 202, { ok: true, normalized });
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/hermes/actions") {
    await handleHermesAction(request, response, await readJson(request));
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/hermes/bridge/status") {
    sendJson(response, 200, hermesBridgeStatus());
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/hermes/bridge/capabilities") {
    sendJson(response, 200, await getHermesBridgeCapabilities());
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/hermes/bridge/runs") {
    const run = await startHermesBridgeRun(await readJson(request));
    sendJson(response, 202, { ok: true, run });
    return;
  }

  const runMatch = url.pathname.match(/^\/api\/hermes\/bridge\/runs\/([^/]+)(?:\/([^/]+))?$/);
  if (runMatch) {
    const runId = decodeURIComponent(runMatch[1]);
    const action = runMatch[2];
    if (request.method === "GET" && !action) {
      sendJson(response, 200, await getHermesBridgeRun(runId));
      return;
    }
    if (request.method === "GET" && action === "events") {
      const accept = request.headers.accept ?? "";
      if (accept.includes("text/event-stream")) {
        const upstream = await openHermesBridgeRunEvents(runId);
        response.writeHead(200, {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
          Connection: "keep-alive",
          "Access-Control-Allow-Origin": "*"
        });
        await streamHermesBridgeRunEvents(
          runId,
          (event) => response.write(`data: ${JSON.stringify(event)}\n\n`),
          { response: upstream }
        );
        response.end();
        return;
      }
      const events = [];
      await streamHermesBridgeRunEvents(runId, (event) => events.push(event));
      sendJson(response, 200, { events });
      return;
    }
    if (request.method === "POST" && action === "approval") {
      sendJson(response, 202, await approveHermesBridgeRun(runId, await readJson(request)));
      return;
    }
    if (request.method === "POST" && action === "stop") {
      sendJson(response, 202, await stopHermesBridgeRun(runId, await readJson(request)));
      return;
    }
  }

  const codingPayload = request.method === "POST" ? await readJson(request) : undefined;
  const codingRoutes = {
    "/api/apps/coding-agent/tasks": async () =>
      request.method === "GET"
        ? {
            ok: true,
            statusCode: 200,
            tasks: visibleCodingTasks(await codingTaskItems(), {
              includeArchived: url.searchParams.get("includeArchived") === "true",
              status: url.searchParams.get("status")
            })
          }
        : registerCodingTask(codingPayload),
    "/api/apps/coding-agent/intake-plan": () => planCodingTask(codingPayload),
    "/api/apps/coding-agent/queue-plan": () => planCodingQueue(codingPayload),
    "/api/apps/coding-agent/pr-pickup": () => pickupCodingPr(codingPayload),
    "/api/apps/coding-agent/issue-triage": () => triageCodingIssue(codingPayload),
    "/api/apps/coding-agent/risk-review": () => reviewCodingRisk(codingPayload),
    "/api/apps/coding-agent/signals": () => recordCodingSignal(codingPayload),
    "/api/apps/coding-agent/findings": () =>
      codingPayload.synthesize
        ? synthesizeCodingFindings(codingPayload)
        : recordCodingFinding(codingPayload),
    "/api/apps/coding-agent/regression-memory": () => recordCodingRegressionMemory(codingPayload),
    "/api/apps/coding-agent/goal-mutations": () => planCodingGoalMutation(codingPayload),
    "/api/apps/coding-agent/coordination": () => syncCodingCoordination(codingPayload),
    "/api/apps/coding-agent/control": () => applyCodingControl(codingPayload),
    "/api/apps/coding-agent/queue": () => enqueueCodingQueue(codingPayload),
    "/api/apps/coding-agent/pr-status": () => syncPrStatus(codingPayload),
    "/api/apps/coding-agent/reconcile": () => reconcileCodingTasks(codingPayload),
    "/api/apps/coding-agent/pr-maintenance": () => runPrMaintenance(codingPayload),
    "/api/apps/coding-agent/archive": () => archiveCoding(codingPayload)
  };

  if (codingRoutes[url.pathname]) {
    const result = await codingRoutes[url.pathname]();
    sendJson(response, result.statusCode ?? (result.ok === false ? 400 : 202), result);
    return;
  }

  sendError(response, 404, "not_found", `No route for ${request.method} ${url.pathname}`);
}

const server = http.createServer((request, response) => {
  handleRoute(request, response).catch((error) => {
    console.error(error);
    sendError(
      response,
      500,
      "internal_error",
      error instanceof Error ? error.message : String(error)
    );
  });
});

server.listen(port, "127.0.0.1", () => {
  console.log(`Hermes Dashboard API listening on http://127.0.0.1:${port}`);
});
