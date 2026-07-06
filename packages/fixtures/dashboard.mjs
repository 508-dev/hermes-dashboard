import { alert, dashboardContract, metric } from "../contracts/index.mjs";
import { hermesCapabilities } from "../integrations/hermes.mjs";

export function dashboardFixture() {
  return dashboardContract({
    health: {
      level: "ok",
      summary: "Hermes Dashboard is ready for local development."
    },
    metrics: [
      metric("Managed tasks", "0", "fixture"),
      metric("Open PRs", "0", "fixture"),
      metric("Connector commands", "0", "fixture"),
      metric("Approval gates", "enabled", "default")
    ],
    alerts: [
      alert({
        id: "alert_public_bootstrap",
        title: "Public framework bootstrap",
        detail:
          "This repo ships the reusable Hermes Dashboard contracts, coding-agent lifecycle, and connector normalizers without private app integrations.",
        severity: "low",
        source: "hermes-dashboard"
      })
    ],
    hermes: {
      status: "context-ready",
      contextEndpoint: "/api/hermes/context",
      actionEndpoint: "/api/hermes/actions",
      capabilities: hermesCapabilities(),
      actions: [],
      events: []
    },
    connectors: {
      supported: ["slack", "discord", "dashboard", "github"],
      commands: []
    },
    apps: {
      manifests: [],
      panels: [],
      items: []
    }
  });
}
