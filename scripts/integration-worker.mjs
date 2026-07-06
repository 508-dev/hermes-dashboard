import { execFile } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { promisify } from "node:util";

import {
  codingAgentExecutorPayload,
  codingAgentPolicyFromEnv,
  commentRequestsCodingAgentPickup,
  evaluateCodingAgentPrPickup,
  relevantCodingAgentRegressionMemory,
  shortRepoName
} from "../packages/integrations/coding-agent.mjs";

const execFileAsync = promisify(execFile);

function envNumber(name, fallback) {
  const value = Number.parseInt(process.env[name] ?? "", 10);
  return Number.isFinite(value) ? value : fallback;
}

function authHeaders(token) {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function dashboardBaseUrl() {
  return (process.env.HERMES_DASHBOARD_API_BASE_URL ?? "http://127.0.0.1:8810").replace(/\/$/, "");
}

function dashboardToken() {
  return process.env.HERMES_DASHBOARD_API_TOKEN ?? "";
}

function envList(name, env = process.env) {
  return String(env[name] ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

async function postDashboardAction(path, payload = {}) {
  const response = await fetch(`${dashboardBaseUrl()}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...authHeaders(dashboardToken())
    },
    body: JSON.stringify(payload)
  });
  if (!response.ok) {
    throw new Error(`Dashboard POST ${path} failed with HTTP ${response.status}`);
  }
  return response.json();
}

async function getDashboardJson(path) {
  const response = await fetch(`${dashboardBaseUrl()}${path}`, {
    headers: authHeaders(dashboardToken())
  });
  if (!response.ok) {
    throw new Error(`Dashboard GET ${path} failed with HTTP ${response.status}`);
  }
  return response.json();
}

export async function runIngestion(source, task) {
  try {
    return { source, ...(await task()) };
  } catch (error) {
    return {
      source,
      error: true,
      message: error instanceof Error ? error.message : String(error)
    };
  }
}

function githubRepoForTask(task, env = process.env) {
  const repo = task.githubRepo ?? task.github_repo ?? task.repo;
  if (!repo) {
    return undefined;
  }
  if (String(repo).includes("/")) {
    return String(repo);
  }
  const owner = env.CODING_AGENT_GITHUB_OWNER ?? env.GITHUB_OWNER;
  return owner ? `${owner}/${repo}` : undefined;
}

function isoTime(value) {
  const date = value ? new Date(value) : undefined;
  return date && !Number.isNaN(date.valueOf()) ? date.toISOString() : undefined;
}

function eventTime(event) {
  return isoTime(event.completed_at ?? event.submitted_at ?? event.updated_at ?? event.created_at);
}

function eventKey(event) {
  return `${event.kind}:${event.id ?? event.node_id ?? event.url ?? eventTime(event)}`;
}

function cursorTime(cursor) {
  return isoTime(cursor?.updatedAt ?? cursor?.updated_at);
}

function afterCursor(event, cursor) {
  const since = cursorTime(cursor);
  const time = eventTime(event);
  if (!since || !time) {
    return true;
  }
  return time > since;
}

function newestCursor(events, previousCursor) {
  const newest = events.map(eventTime).filter(Boolean).sort().at(-1);
  return {
    updatedAt: newest ?? cursorTime(previousCursor) ?? new Date().toISOString(),
    eventKeys: events.map(eventKey)
  };
}

function actionablePrEvents(events) {
  return events.filter((event) => {
    if (event.kind === "review") {
      return ["CHANGES_REQUESTED", "COMMENTED"].includes(String(event.state ?? "").toUpperCase());
    }
    if (event.kind === "check") {
      return ["failure", "timed_out", "cancelled", "action_required"].includes(
        String(event.conclusion ?? "").toLowerCase()
      );
    }
    return event.kind === "comment";
  });
}

function normalizeReview(review) {
  return {
    kind: "review",
    id: review.id,
    state: review.state,
    body: review.body,
    author: review.user?.login,
    submitted_at: review.submitted_at,
    html_url: review.html_url
  };
}

function normalizeComment(comment) {
  return {
    kind: "comment",
    id: comment.id,
    body: comment.body,
    author: comment.user?.login,
    created_at: comment.created_at,
    updated_at: comment.updated_at,
    html_url: comment.html_url
  };
}

function normalizeCheckRun(check) {
  return {
    kind: "check",
    id: check.id,
    name: check.name,
    status: check.status,
    conclusion: check.conclusion,
    started_at: check.started_at,
    completed_at: check.completed_at,
    html_url: check.html_url
  };
}

export async function ghJson(path, { command = execFileAsync } = {}) {
  const { stdout } = await command("gh", ["api", path], {
    maxBuffer: 10 * 1024 * 1024
  });
  return JSON.parse(stdout);
}

function codingAgentPickupRepos(env = process.env) {
  const explicit = envList("CODING_AGENT_PICKUP_REPOS", env);
  if (explicit.length) {
    return explicit;
  }
  return envList("CODING_AGENT_ALLOWED_REPOS", env);
}

function codingAgentIssueTriageRepos(env = process.env) {
  const explicit = envList("CODING_AGENT_ISSUE_TRIAGE_REPOS", env);
  if (explicit.length) {
    return explicit;
  }
  return codingAgentPickupRepos(env);
}

export async function discoverCodingAgentPrPickups(options = {}) {
  const env = options.env ?? process.env;
  const repos = options.repos ?? codingAgentPickupRepos(env);
  if (!repos.length) {
    return { skipped: true, reason: "missing_coding_agent_pickup_repos" };
  }
  const gh = options.ghJson ?? ghJson;
  const tasksResponse = await getDashboardJson("/api/apps/coding-agent/tasks?includeArchived=true");
  const managedKeys = new Set(
    (tasksResponse.tasks ?? []).map((task) =>
      `${task.githubRepo ?? task.repo ?? ""}#${task.prNumber ?? ""}`.toLowerCase()
    )
  );
  const policy = codingAgentPolicyFromEnv(env);
  let scanned = 0;
  let pickedUp = 0;
  let skipped = 0;

  for (const repo of repos) {
    const comments = await gh(
      `/repos/${repo}/issues/comments?per_page=${envNumber("CODING_AGENT_PICKUP_COMMENT_LIMIT", 50)}`
    );
    for (const comment of comments) {
      scanned += 1;
      const issueUrl = comment.issue_url ?? "";
      const issueNumber = Number.parseInt(issueUrl.split("/").at(-1) ?? "", 10);
      if (!issueNumber || !commentRequestsCodingAgentPickup(comment.body)) {
        skipped += 1;
        continue;
      }
      const evaluation = evaluateCodingAgentPrPickup(
        {
          repo,
          prNumber: issueNumber,
          author: comment.user?.login,
          authorAssociation: comment.author_association,
          isBot: comment.user?.type === "Bot"
        },
        policy
      );
      if (!evaluation.ok) {
        await postDashboardAction("/api/apps/coding-agent/pr-pickup", {
          repo,
          githubRepo: repo,
          prNumber: issueNumber,
          pickupSource: "github-comment",
          pickupCommentId: comment.id,
          pickupCommentUrl: comment.html_url,
          pickupMarker: comment.body,
          author: comment.user?.login,
          authorAssociation: comment.author_association,
          isBot: comment.user?.type === "Bot"
        });
        skipped += 1;
        continue;
      }
      const key = `${repo}#${issueNumber}`.toLowerCase();
      if (managedKeys.has(key)) {
        skipped += 1;
        continue;
      }
      const pr = await gh(`/repos/${repo}/pulls/${issueNumber}`);
      const result = await postDashboardAction("/api/apps/coding-agent/pr-pickup", {
        repo: shortRepoName(repo),
        githubRepo: repo,
        prNumber: issueNumber,
        title: pr.title,
        branch: pr.head?.ref,
        baseBranch: pr.base?.ref,
        prUrl: pr.html_url,
        headSha: pr.head?.sha,
        pickupSource: "github-comment",
        pickupCommentId: comment.id,
        pickupCommentUrl: comment.html_url,
        pickupMarker: comment.body,
        author: comment.user?.login,
        authorAssociation: comment.author_association
      });
      if (result.ok) {
        pickedUp += 1;
        managedKeys.add(key);
      }
    }
  }
  return { scanned, pickedUp, skipped };
}

export async function discoverCodingAgentIssueTriage(options = {}) {
  const env = options.env ?? process.env;
  const repos = options.repos ?? codingAgentIssueTriageRepos(env);
  if (!repos.length) {
    return { skipped: true, reason: "missing_coding_agent_issue_triage_repos" };
  }
  const gh = options.ghJson ?? ghJson;
  let scanned = 0;
  let triaged = 0;

  for (const repo of repos) {
    const issues = await gh(`/repos/${repo}/issues?state=open&per_page=50`);
    for (const issue of issues) {
      if (issue.pull_request) {
        continue;
      }
      scanned += 1;
      const result = await postDashboardAction("/api/apps/coding-agent/issue-triage", {
        repo: shortRepoName(repo),
        githubRepo: repo,
        issueNumber: issue.number,
        title: issue.title,
        body: issue.body,
        author: issue.user?.login,
        authorAssociation: issue.author_association,
        issueUrl: issue.html_url
      });
      if (result.item) {
        triaged += 1;
      }
    }
  }
  return { scanned, triaged };
}

export async function fetchCodingTaskPrSnapshot(task, options = {}) {
  const gh = options.ghJson ?? ghJson;
  const repo = githubRepoForTask(task, options.env ?? process.env);
  if (!repo || !task.prNumber) {
    return { skipped: true, reason: "missing_repo_or_pr" };
  }

  const pr = await gh(`/repos/${repo}/pulls/${task.prNumber}`);
  const [reviews, issueComments, reviewComments, checks] = await Promise.all([
    gh(`/repos/${repo}/pulls/${task.prNumber}/reviews?per_page=100`),
    gh(`/repos/${repo}/issues/${task.prNumber}/comments?per_page=100`),
    gh(`/repos/${repo}/pulls/${task.prNumber}/comments?per_page=100`),
    gh(`/repos/${repo}/commits/${pr.head.sha}/check-runs?per_page=100`)
  ]);
  const events = [
    ...reviews.map(normalizeReview),
    ...issueComments.map(normalizeComment),
    ...reviewComments.map(normalizeComment),
    ...(checks.check_runs ?? []).map(normalizeCheckRun)
  ].filter((event) => afterCursor(event, task.githubCursor));
  const actionable = actionablePrEvents(events);
  return {
    repo,
    pr,
    events,
    actionable,
    cursor: newestCursor(events, task.githubCursor),
    checks: {
      conclusion: (checks.check_runs ?? []).some((check) => check.conclusion === "failure")
        ? "failure"
        : "success",
      failed: (checks.check_runs ?? []).filter((check) => check.conclusion === "failure")
    }
  };
}

export async function pollCodingAgentPrs(options = {}) {
  const tasksResponse = await getDashboardJson("/api/apps/coding-agent/tasks");
  const tasks = (tasksResponse.tasks ?? []).filter((task) =>
    ["pr-open", "changes-requested", "waiting-for-approval"].includes(task.status)
  );
  let scanned = 0;
  let updated = 0;
  let dispatched = 0;

  const memories = (
    await getDashboardJson("/api/apps/coding-agent/items?type=coding-regression-memory")
  ).items;

  for (const task of tasks) {
    scanned += 1;
    const snapshot = await fetchCodingTaskPrSnapshot(task, options);
    if (snapshot.skipped) {
      continue;
    }
    const regressionMemory = relevantCodingAgentRegressionMemory(task, memories, snapshot);
    await postDashboardAction("/api/apps/coding-agent/pr-status", {
      taskId: task.id,
      repo: task.repo,
      githubRepo: snapshot.repo,
      prNumber: task.prNumber,
      prUrl: snapshot.pr.html_url,
      branch: snapshot.pr.head?.ref,
      headSha: snapshot.pr.head?.sha,
      prState: snapshot.pr.merged ? "MERGED" : snapshot.pr.state?.toUpperCase(),
      reviewState: snapshot.actionable.some(
        (event) => event.kind === "review" && event.state === "CHANGES_REQUESTED"
      )
        ? "CHANGES_REQUESTED"
        : undefined,
      checks: snapshot.checks,
      githubCursor: snapshot.cursor,
      latestPrEvents: snapshot.actionable,
      regressionMemory
    });
    updated += 1;
    if (snapshot.actionable.length) {
      await postDashboardAction("/api/hermes/actions", {
        origin: "dashboard",
        capabilityId: "update-coding-task",
        target: "coding-agent",
        title: `Update coding task ${task.id}`,
        payload: codingAgentExecutorPayload(task, {
          ...snapshot,
          regressionMemory
        }),
        idempotencyKey: `coding-task:${task.id}:${snapshot.cursor.updatedAt}`
      });
      dispatched += 1;
    }
  }
  return { scanned, updated, dispatched };
}

export async function reconcileCodingAgentJobs() {
  return postDashboardAction("/api/apps/coding-agent/reconcile", {
    staleRunningMinutes: envNumber("CODING_AGENT_STALE_RUNNING_MINUTES", 90)
  });
}

export async function runConfiguredIngestions() {
  const tasks = [];
  if (process.env.CODING_AGENT_RECONCILE_ENABLED === "true") {
    tasks.push(runIngestion("coding-agent-reconcile", reconcileCodingAgentJobs));
  }
  if (process.env.CODING_AGENT_PR_PICKUP_ENABLED === "true") {
    tasks.push(runIngestion("coding-agent-pr-pickup", discoverCodingAgentPrPickups));
  }
  if (process.env.CODING_AGENT_ISSUE_TRIAGE_ENABLED === "true") {
    tasks.push(runIngestion("coding-agent-issue-triage", discoverCodingAgentIssueTriage));
  }
  if (process.env.CODING_AGENT_PR_POLL_ENABLED === "true") {
    tasks.push(runIngestion("coding-agent-pr-poll", pollCodingAgentPrs));
  }
  return Promise.all(tasks);
}

if (import.meta.main) {
  const intervalSeconds = envNumber("INTEGRATION_WORKER_INTERVAL_SECONDS", 60);
  let keepRunning = true;
  while (keepRunning) {
    console.log(JSON.stringify(await runConfiguredIngestions(), null, 2));
    if (process.env.INTEGRATION_WORKER_ONCE === "true") {
      keepRunning = false;
    } else {
      await sleep(intervalSeconds * 1000);
    }
  }
}
