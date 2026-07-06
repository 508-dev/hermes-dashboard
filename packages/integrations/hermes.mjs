import { randomUUID } from "node:crypto";

import { alert, hermesAction, hermesCapability } from "../contracts/index.mjs";

export function normalizeHermesEvent(payload) {
  const id = payload.id ?? `hermes_${Date.now()}`;
  return {
    event: {
      id,
      source: "hermes",
      type: payload.type ?? "message",
      ts: payload.ts ?? new Date().toISOString(),
      payload
    },
    alert: payload.alert
      ? alert({
          id,
          title: payload.alert.title ?? payload.title ?? "Hermes alert",
          detail: payload.alert.detail ?? payload.detail ?? "",
          severity: payload.alert.severity ?? payload.severity ?? "low",
          source: "Hermes"
        })
      : undefined
  };
}

export function hermesCapabilities() {
  return [
    hermesCapability({
      id: "start-coding-task",
      title: "Start coding task",
      target: "coding-agent",
      description: "Ask Hermes to execute a managed coding task through the coding-agent plugin."
    }),
    hermesCapability({
      id: "update-coding-task",
      title: "Update coding task",
      target: "coding-agent",
      description: "Resume a managed task after PR feedback, failed checks, or operator follow-up."
    }),
    hermesCapability({
      id: "summarize-dashboard",
      title: "Summarize dashboard",
      target: "dashboard",
      description: "Summarize current health, approvals, tasks, and connector activity."
    })
  ];
}

export function hermesActionIdFromIdempotencyKey(idempotencyKey) {
  return `ha_${Buffer.from(String(idempotencyKey)).toString("base64url").slice(0, 48)}`;
}

export function createHermesAction(payload) {
  const now = new Date().toISOString();
  const id =
    payload.id ??
    (payload.idempotencyKey
      ? hermesActionIdFromIdempotencyKey(payload.idempotencyKey)
      : `ha_${randomUUID()}`);
  return hermesAction({
    id,
    idempotencyKey: payload.idempotencyKey,
    capabilityId: payload.capabilityId,
    target: payload.target ?? payload.capabilityId,
    title: payload.title ?? payload.capabilityId ?? "Hermes action",
    status: payload.status ?? "queued",
    origin: payload.origin ?? "hermes",
    payload: payload.payload ?? {},
    dispatch: payload.dispatch,
    bridgeRunId: payload.bridgeRunId,
    createdAt: payload.createdAt ?? now,
    updatedAt: now
  });
}

export function hermesContextFromDashboard(dashboard) {
  const codingItems = (dashboard.apps?.items ?? []).filter((item) => item.app === "coding-agent");
  const connectorCommands = dashboard.connectors?.commands ?? [];
  return {
    generatedAt: dashboard.generatedAt,
    health: dashboard.health,
    metrics: dashboard.metrics,
    alerts: dashboard.alerts,
    capabilities: dashboard.hermes?.capabilities ?? [],
    codingAgent: {
      tasks: codingItems.filter((item) => item.type === "coding-task").map((item) => item.payload),
      improvementSignals: codingItems.filter((item) => item.type === "coding-improvement-signal"),
      findings: codingItems.filter((item) => item.type === "coding-improvement-finding")
    },
    connectors: {
      supported: dashboard.connectors?.supported ?? [],
      recentCommands: connectorCommands.slice(0, 20)
    }
  };
}
