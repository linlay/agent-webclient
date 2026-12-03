import type { AdminAgentConnectorBinding, AdminAgentConnectorsResponse, AdminToolSummary, ConnectorSummary } from "@/shared/data";
import { toolsForConnector } from "./connectorCatalog";

export interface AgentConnectorCapability {
  id: string;
  name: string;
  description?: string;
  iconUrl?: string;
  preset: boolean;
  private?: boolean;
  active: boolean;
  pendingRemoval?: boolean;
  draftChange?: "add" | "remove";
  missing: boolean;
  connector?: ConnectorSummary;
  tools: AdminToolSummary[];
}

/** Source declarations and the editable draft are separate from the live mounting snapshot. */
export function projectAgentConnectorDraft(
  agentKey: string,
  items: AgentConnectorCapability[],
  catalog: ConnectorSummary[],
  savedIds: string[],
  selectedIds: string[],
): AgentConnectorCapability[] {
  const additionalIds = [...new Set([...savedIds, ...selectedIds])].filter(id => !items.some(item => item.id === id));
  const additional = agentConnectorCapabilitiesFromBindings(agentKey, additionalIds.map(id => ({ id, source: "agent", active: false })), catalog);
  return [...items, ...additional].map(item => ({
    ...item,
    draftChange: item.preset || item.private ? undefined
      : savedIds.includes(item.id) && !selectedIds.includes(item.id) ? "remove"
      : !savedIds.includes(item.id) && selectedIds.includes(item.id) ? "add" : undefined,
  }));
}

export function agentConnectorCapabilities(selection: AdminAgentConnectorsResponse, catalog: ConnectorSummary[]): AgentConnectorCapability[] {
  const ids = [...new Set([...selection.presetConnectorIds, ...selection.declaredConnectorIds, ...selection.connectorIds, ...selection.activeConnectorIds])];
  return agentConnectorCapabilitiesFromBindings(selection.agentKey, ids.map(id => ({ id,
    source: selection.privateConnectorIds?.includes(id) ? "private" : selection.presetConnectorIds.includes(id) ? "preset" : "agent",
    active: selection.activeConnectorIds.includes(id),
    pendingRemoval: !selection.connectorIds.includes(id),
  })), catalog);
}

export function agentConnectorCapabilitiesFromBindings(agentKey: string, bindings: AdminAgentConnectorBinding[], catalog: ConnectorSummary[]): AgentConnectorCapability[] {
  return bindings.map(({ id, source, active, pendingRemoval }) => {
    const found = source === "private" ? undefined : catalog.find(item => item.id === id);
    // MCP instances are Agent-specific. Never show another Agent's tools here.
    const connector = found && { ...found, mcp: found.mcp?.filter(server => !server.agentKey || server.agentKey === agentKey) };
    const matched = connector ? toolsForConnector(connector) : [];
    return {
      id, name: connector?.name || id, description: connector?.description, iconUrl: connector?.iconUrl,
      preset: source === "preset", ...(source === "private" ? { private: true } : {}), active, pendingRemoval,
      missing: !connector && source !== "private", connector,
      tools: matched,
    };
  });
}
