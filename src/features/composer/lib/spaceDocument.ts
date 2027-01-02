import type { Agent } from "@/features/agents/lib/agentState";
import { MAX_SPACE_REFERENCES } from "@/shared/contracts/generated/agentWebclientBridge";
import { isPlatformBackendMode } from "@/shared/config/backendMode";
import { isSpaceDocumentName, isSpaceDocumentReference, spaceDocumentNodeKey } from "@/shared/contracts/references";
import { isDesktopAppMode } from "@/shared/utils/routing";
import type { ComposerContextReferenceInput } from "./composerAttachments";

export const SPACE_CONNECTOR = "builtin.space-control";

export function supportsSpaceDocument(agent: Agent | null | undefined, agentKey: string, chatId: string) {
  return !!agent && agent.key === agentKey && !!agentKey && !agentKey.startsWith("~") && !chatId.startsWith("~")
    && (!agent.engine || agent.engine === "native")
    && ["GENERAL", "CODER", "KBASE", "EXECUTOR"].includes(String(agent.mode).toUpperCase())
    && isDesktopAppMode() && isPlatformBackendMode() && typeof window !== "undefined"
    && window.location.pathname.startsWith("/agent/");
}

// Preset tools need not appear among user-selected connector IDs. Platform
// checks the effective tool set and Desktop checks the actual document rights.
export function hasSpaceConnector(agent: Agent | null | undefined): boolean {
  return Boolean(agent?.connectors?.includes(SPACE_CONNECTOR) ||
    (Array.isArray(agent?.tools) && agent.tools.includes("cloud_space")));
}

// A fresh pick replaces only the matching project/node, retaining its position
// in the list. Each individual batch and the final query must be unambiguous.
export function mergeSpaceDocumentReferences(current: readonly unknown[], picked: readonly unknown[] = []) {
  const files = new Map<string, ComposerContextReferenceInput>();
  for (const batch of [current, picked]) {
    const seen = new Set<string>();
    for (const ref of batch) {
      if (!isSpaceDocumentReference(ref)) continue;
      const node = spaceDocumentNodeKey(ref.id);
      if (!node || seen.has(node) || typeof ref.id !== "string" || !isSpaceDocumentName(ref.name))
        return "composer.spaceDocument.invalid";
      seen.add(node);
      files.set(node, { ...ref, id: ref.id, name: ref.name });
      if (files.size > MAX_SPACE_REFERENCES) return "composer.spaceDocument.limit";
    }
  }
  const selected = [...files.values()];
  const picks = new Set(selected.map(ref => ref.id.split(":pick:")[1]));
  if (picks.size !== selected.length) return "composer.spaceDocument.invalid";
  return selected;
}

export function spaceDocumentIssue(refs: readonly unknown[], agent: Agent | null | undefined, agentKey: string,
  chatId: string, blocked: boolean) {
  const files = mergeSpaceDocumentReferences(refs);
  if (typeof files === "string") return files;
  if (files.length === 0) return;
  if (blocked || !supportsSpaceDocument(agent, agentKey, chatId)) return "composer.spaceDocument.unsupported";
  if (!hasSpaceConnector(agent)) return "composer.spaceDocument.connect";
}
