import { createHash, randomUUID } from "node:crypto";

import { connectorCommand } from "../contracts/index.mjs";

const PICKUP_PATTERN =
  /(?:@coding-agent|\/coding-agent|coding-agent)[:\s]+(?:pick\s*up|pickup)\s+(?<repo>[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)?#(?<prNumber>\d+)/i;
const PLAN_PATTERN =
  /(?:@coding-agent|\/coding-agent|coding-agent)[:\s]+(?:plan|start|work\s+on)\s+(?<repo>[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)?[:\s-]+(?<request>[\s\S]+)/i;

function stableId(prefix, parts) {
  const hash = createHash("sha256")
    .update(parts.filter(Boolean).join("|"))
    .digest("hex")
    .slice(0, 16);
  return `${prefix}_${hash}`;
}

function trim(value) {
  return String(value ?? "").trim();
}

function parseCodingAgentCommand(text) {
  const pickup = PICKUP_PATTERN.exec(text);
  if (pickup?.groups) {
    return {
      command: "pickup-pr",
      actionId: "pickup-existing-pr",
      payload: {
        githubRepo: pickup.groups.repo,
        repo: pickup.groups.repo,
        prNumber: Number.parseInt(pickup.groups.prNumber, 10),
        pickupSource: "connector-command",
        pickupMarker: pickup[0]
      }
    };
  }

  const plan = PLAN_PATTERN.exec(text);
  if (plan?.groups) {
    return {
      command: "plan-task",
      actionId: "plan-coding-queue",
      payload: {
        githubRepo: plan.groups.repo,
        repo: plan.groups.repo,
        request: trim(plan.groups.request),
        title: trim(plan.groups.request).split("\n")[0].slice(0, 90),
        pickupSource: "connector-command"
      }
    };
  }

  return {
    command: "unknown",
    actionId: undefined,
    payload: {
      reason: "unsupported_connector_command"
    }
  };
}

export function normalizeConnectorCommand(input = {}, options = {}) {
  const now = options.now ?? new Date().toISOString();
  const text = trim(input.text ?? input.content ?? input.body);
  const parsed = parseCodingAgentCommand(text);
  const connector = input.connector ?? options.connector ?? "unknown";
  return connectorCommand({
    id:
      input.id ??
      stableId(`connector_${connector}`, [
        connector,
        input.channel,
        input.thread,
        input.messageId ?? input.ts,
        text
      ]) ??
      `connector_${randomUUID()}`,
    connector,
    command: parsed.command,
    actionId: parsed.actionId,
    actor: input.actor,
    channel: input.channel,
    thread: input.thread,
    text,
    payload: {
      ...parsed.payload,
      ...input.payload,
      sourceConnector: connector
    },
    sourceUrl: input.sourceUrl,
    createdAt: input.createdAt ?? now
  });
}

export function normalizeSlackEvent(payload = {}, options = {}) {
  const event = payload.event ?? payload;
  const channel = event.channel ?? payload.channel_id ?? payload.channel;
  const thread = event.thread_ts ?? event.ts ?? payload.thread_ts;
  return normalizeConnectorCommand(
    {
      connector: "slack",
      id: payload.event_id,
      actor: event.user ?? event.bot_id ?? payload.user_id,
      channel,
      thread,
      messageId: event.ts,
      text: event.text,
      sourceUrl: payload.event_context,
      payload: {
        slackTeamId: payload.team_id,
        slackEventId: payload.event_id,
        rawEventType: event.type
      }
    },
    options
  );
}

export function normalizeDiscordMessage(payload = {}, options = {}) {
  const message = payload.message ?? payload;
  const author = message.author ?? payload.author ?? {};
  const channel = message.channel_id ?? payload.channel_id;
  const thread = message.thread_id ?? channel;
  return normalizeConnectorCommand(
    {
      connector: "discord",
      id: message.id,
      actor: author.username ?? author.id ?? payload.user_id,
      channel,
      thread,
      messageId: message.id,
      text: message.content,
      sourceUrl: message.jump_url,
      payload: {
        discordGuildId: message.guild_id ?? payload.guild_id,
        discordMessageId: message.id
      }
    },
    options
  );
}

export function connectorCommandToCodingAgentPayload(command) {
  return {
    ...command.payload,
    coordination: {
      surface: command.connector,
      threadId: command.thread,
      messageId: command.payload?.slackEventId ?? command.payload?.discordMessageId ?? command.id,
      url: command.sourceUrl,
      createdBy: command.actor
    }
  };
}
