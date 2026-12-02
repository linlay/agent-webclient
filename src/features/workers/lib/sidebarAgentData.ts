import { getAgents, type GetAgentsOptions } from "@/shared/data";
import { hasAgentProjectWorkspace } from "@/features/agents/lib/agentState";
import type { WorkerListItem } from "./workerState";

type SidebarOptions = Pick<GetAgentsOptions, "includeChats" | "chatsPinned">;

function directoryRows(data: unknown): WorkerListItem[] {
  return Array.isArray(data) ? data.filter(row => typeof row?.key === "string" && row.key.trim()) : [];
}

export async function readSidebarAgents({ includeChats, chatsPinned }: SidebarOptions = {}): Promise<WorkerListItem[]> {
  const response = await getAgents({ scope: "all", includeChats, chatsPinned });
  const rows = directoryRows(response.data);
  const projects = rows.filter(hasAgentProjectWorkspace);
  const ordinary = rows.filter(agent => !hasAgentProjectWorkspace(agent));

  if (ordinary.some(agent => !Array.isArray(agent.visibilityScopes))) {
    // Older summaries lack visibility. Read membership only, keeping previews from the same full directory.
    const nav = await getAgents({ scope: "nav", hasWorkspace: false });
    const visible = new Set(directoryRows(nav.data).map(agent => agent.key));
    return [...ordinary.filter(agent => visible.has(agent.key)), ...projects];
  }
  return [...ordinary.filter(agent => agent.visibilityScopes?.includes("nav")), ...projects];
}
