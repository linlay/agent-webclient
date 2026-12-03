import type { ConnectorConnection, ConnectorPreparation, ConnectorSummary } from "@/shared/data";

export class ConnectorChatError extends Error {
  constructor(public readonly reason: "configurationRequired" | "authorizationRequired" | "preparationFailed" | "preparationTimeout" | "invalidResponse") {
    super(`connectors.chat.${reason}`);
  }
}

export function readConnectorConnection(value: ConnectorConnection, id: string): ConnectorConnection {
  if (!value || value.connectorId !== id || typeof value.configured !== "boolean" || typeof value.configurationRequired !== "boolean"
    || !["no_auth", "configuration_required", "pending_verification", "preparing", "authorization_required", "ready", "unavailable"].includes(value.readiness)
    || value.authentication?.connectorId !== id || !value.capabilities || typeof value.capabilities.hasCli !== "boolean"
    || value.readiness === "no_auth" && (value.capabilities.authMode !== "none" || value.authentication.status !== "no_auth" || value.configured || value.configurationRequired)
    || value.readiness === "ready" && (!value.configured || !["authorized", "configured", "delegated"].includes(value.authentication.status))
    || value.preparation && (value.preparation.connectorId !== id || !["pending", "preparing", "ready", "failed", "canceled"].includes(value.preparation.status))) {
    throw new ConnectorChatError("invalidResponse");
  }
  return value;
}

interface ConnectorPreparationDependencies {
  readConnection: () => Promise<ConnectorConnection>;
  prepare: () => Promise<ConnectorPreparation>;
  wait: () => Promise<void>;
  assertCurrent: () => void;
  now: () => number;
  onPhase: (phase: "preparing") => void;
}

export async function ensureConnectorPrepared(item: Pick<ConnectorSummary, "id" | "hasCli" | "builtin">, deps: ConnectorPreparationDependencies): Promise<ConnectorConnection> {
  let connection = readConnectorConnection(await deps.readConnection(), item.id);
  deps.assertCurrent();
  if (connection.capabilities.hasCli && !item.builtin && connection.preparation?.status !== "ready") {
    deps.onPhase("preparing");
    const deadline = deps.now() + 60_000;
    if (connection.preparation?.status !== "preparing") {
      const preparation = await deps.prepare();
      deps.assertCurrent();
      if (preparation?.connectorId !== item.id || !["pending", "preparing", "ready", "failed", "canceled"].includes(preparation.status)) throw new ConnectorChatError("invalidResponse");
      if (["failed", "canceled"].includes(preparation.status)) throw new ConnectorChatError("preparationFailed");
      connection = readConnectorConnection(await deps.readConnection(), item.id);
      deps.assertCurrent();
    }
    while (connection.preparation?.status !== "ready") {
      if (connection.preparation && ["failed", "canceled"].includes(connection.preparation.status)) throw new ConnectorChatError("preparationFailed");
      if (deps.now() >= deadline) throw new ConnectorChatError("preparationTimeout");
      await deps.wait(); deps.assertCurrent();
      connection = readConnectorConnection(await deps.readConnection(), item.id);
      deps.assertCurrent();
    }
  }
  return connection;
}

export function waitForConnectorPoll(signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const onAbort = () => { clearTimeout(timer); reject(new DOMException("Aborted", "AbortError")); };
    const timer = setTimeout(() => { signal.removeEventListener("abort", onAbort); resolve(); }, 2_000);
    if (signal.aborted) onAbort();
    else signal.addEventListener("abort", onAbort, { once: true });
  });
}
