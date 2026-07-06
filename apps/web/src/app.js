const apiBase = window.__API_BASE_URL__ ?? "";
const bridgeTokenStorageKey = "hermes-dashboard:bridge-token";
const bridgeRunStorageKey = "hermes-dashboard:bridge-run-id";

function byId(id) {
  return document.getElementById(id);
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

async function api(path, options = {}) {
  const token = byId("bridge-token")?.value;
  const response = await fetch(`${apiBase}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers ?? {})
    }
  });
  const text = await response.text();
  const payload = text ? JSON.parse(text) : {};
  if (!response.ok) {
    throw new Error(payload.message ?? `HTTP ${response.status}`);
  }
  return payload;
}

function renderMetrics(metrics = []) {
  byId("metrics").innerHTML = metrics
    .map(
      (metric) => `
        <article class="metric-card">
          <span>${escapeHtml(metric.label)}</span>
          <strong>${escapeHtml(metric.value)}</strong>
          <small>${escapeHtml(metric.delta)}</small>
        </article>
      `
    )
    .join("");
}

function renderTasks(items = []) {
  const tasks = items.filter((item) => item.app === "coding-agent" && item.type === "coding-task");
  byId("task-count").textContent = `${tasks.length} tasks`;
  byId("coding-tasks").innerHTML =
    tasks
      .map((item) => {
        const task = item.payload ?? {};
        return `
          <article class="task-row">
            <div>
              <strong>${escapeHtml(task.title ?? item.title)}</strong>
              <span>${escapeHtml(task.repo ?? "repo pending")}${task.prNumber ? ` · PR #${task.prNumber}` : ""}</span>
            </div>
            <span class="pill">${escapeHtml(task.status ?? item.status)}</span>
          </article>
        `;
      })
      .join("") || `<p class="empty">No managed coding tasks yet.</p>`;
}

function renderConnectorCommands(commands = []) {
  byId("command-count").textContent = `${commands.length} commands`;
  byId("connector-commands").innerHTML =
    commands
      .slice(0, 12)
      .map(
        (command) => `
          <article class="compact-row">
            <div>
              <strong>${escapeHtml(command.connector)} · ${escapeHtml(command.command)}</strong>
              <span>${escapeHtml(command.text)}</span>
            </div>
            <span class="pill">${escapeHtml(command.actionId ?? "ignored")}</span>
          </article>
        `
      )
      .join("") || `<p class="empty">No connector commands recorded.</p>`;
}

function renderPluginPanels(panels = []) {
  byId("plugin-panel-count").textContent = `${panels.length} panels`;
  byId("plugin-panels").innerHTML = panels
    .map(
      (panel) => `
        <article class="compact-row">
          <div>
            <strong>${escapeHtml(panel.title)}</strong>
            <span>${escapeHtml(panel.appId)} · ${escapeHtml(panel.type)}</span>
          </div>
          <span class="pill">${escapeHtml(panel.defaultPosition)}</span>
        </article>
      `
    )
    .join("");
}

function showResult(label, payload) {
  byId("result-status").textContent = label;
  byId("operator-result").textContent = JSON.stringify(payload, null, 2);
}

async function refresh() {
  const [dashboard, commands, bridgeStatus] = await Promise.all([
    api("/api/dashboard"),
    api("/api/connectors/commands"),
    api("/api/hermes/bridge/status").catch((error) => ({
      configured: false,
      reason: error.message
    }))
  ]);
  byId("status-strip").innerHTML =
    `<span class="status-dot"></span>${escapeHtml(dashboard.health.summary)}`;
  byId("hermes-status").textContent = dashboard.hermes?.status ?? "unknown";
  byId("bridge-status").textContent = bridgeStatus.configured ? "Bridge ready" : "Bridge offline";
  renderMetrics(dashboard.metrics);
  renderTasks(dashboard.apps?.items ?? []);
  renderConnectorCommands(commands.commands ?? []);
  renderPluginPanels(dashboard.apps?.panels ?? []);
}

async function submitJson(path, payload) {
  const result = await api(path, {
    method: "POST",
    body: JSON.stringify(payload)
  });
  showResult(path, result);
  await refresh();
}

function wireControls() {
  byId("bridge-token").value = localStorage.getItem(bridgeTokenStorageKey) ?? "";
  byId("bridge-run-id").value = localStorage.getItem(bridgeRunStorageKey) ?? "";
  byId("bridge-token").addEventListener("change", () => {
    localStorage.setItem(bridgeTokenStorageKey, byId("bridge-token").value);
  });
  byId("bridge-run-id").addEventListener("change", () => {
    localStorage.setItem(bridgeRunStorageKey, byId("bridge-run-id").value);
  });
  byId("bridge-refresh").addEventListener("click", refresh);
  byId("bridge-start").addEventListener("click", async () => {
    const result = await api("/api/hermes/bridge/runs", {
      method: "POST",
      body: JSON.stringify({
        input: byId("bridge-prompt").value,
        session_id: "hermes-dashboard"
      })
    });
    const runId = result.run?.id ?? result.id;
    if (runId) {
      byId("bridge-run-id").value = runId;
      localStorage.setItem(bridgeRunStorageKey, runId);
    }
    byId("bridge-events").textContent = JSON.stringify(result, null, 2);
  });
  byId("bridge-stop").addEventListener("click", () =>
    submitJson(`/api/hermes/bridge/runs/${encodeURIComponent(byId("bridge-run-id").value)}/stop`, {
      reason: "operator_requested"
    })
  );
  byId("bridge-approve").addEventListener("click", () =>
    submitJson(
      `/api/hermes/bridge/runs/${encodeURIComponent(byId("bridge-run-id").value)}/approval`,
      {
        approved: true,
        reason: "operator_approved"
      }
    )
  );
  byId("bridge-reject").addEventListener("click", () =>
    submitJson(
      `/api/hermes/bridge/runs/${encodeURIComponent(byId("bridge-run-id").value)}/approval`,
      {
        approved: false,
        reason: "operator_rejected"
      }
    )
  );
  byId("pickup-submit").addEventListener("click", () =>
    submitJson("/api/apps/coding-agent/pr-pickup", {
      repo: byId("pickup-repo").value,
      githubRepo: byId("pickup-repo").value,
      prNumber: Number.parseInt(byId("pickup-pr-number").value, 10),
      title: byId("pickup-title").value,
      branch: byId("pickup-branch").value,
      pickupSource: "dashboard"
    })
  );
  byId("issue-submit").addEventListener("click", () =>
    submitJson("/api/apps/coding-agent/issue-triage", {
      repo: byId("issue-repo").value,
      githubRepo: byId("issue-repo").value,
      issueNumber: Number.parseInt(byId("issue-number").value, 10),
      title: byId("issue-title").value,
      body: byId("issue-body").value,
      author: byId("issue-author").value,
      authorAssociation: byId("issue-association").value
    })
  );
  byId("slack-submit").addEventListener("click", () =>
    submitJson("/api/connectors/slack/events", {
      team_id: "T508",
      event_id: `evt_${Date.now()}`,
      event: {
        type: "app_mention",
        user: "U508",
        channel: "C508",
        ts: String(Date.now() / 1000),
        text: byId("slack-text").value
      }
    })
  );
  byId("discord-submit").addEventListener("click", () =>
    submitJson("/api/connectors/discord/messages", {
      id: `msg_${Date.now()}`,
      author: { username: "operator" },
      channel_id: "discord-channel",
      content: byId("discord-text").value
    })
  );
}

wireControls();
refresh().catch((error) => {
  byId("status-strip").textContent = error.message;
  showResult("startup-error", { error: error.message });
});
