import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Agent } from "@/features/agents/lib/agentState";
import { readDesktopBridges } from "@/features/transport/lib/desktopBridge";
import { MAX_SPACE_REFERENCES } from "@/shared/contracts/generated/agentWebclientBridge";
import { isSpaceDocumentReference } from "@/shared/contracts/references";
import { useI18n } from "@/shared/i18n";
import type { ComposerContextReferenceInput } from "../lib/composerAttachments";
import { hasSpaceConnector, mergeSpaceDocumentReferences, supportsSpaceDocument } from "../lib/spaceDocument";

interface SpacePickerInput {
  agent: Agent | null;
  agentKey: string;
  chatId: string;
  scope: string;
  enabled: boolean;
  references: readonly unknown[];
  select: (references: ComposerContextReferenceInput[]) => void;
  warn: (message: string) => void;
}

export function useSpaceDocumentPicker({agent, agentKey, chatId, scope, enabled, references, select, warn}: SpacePickerInput) {
  const { t } = useI18n();
  const bridge = enabled && supportsSpaceDocument(agent, agentKey, chatId)
    ? readDesktopBridges().workPanel : null;
  const connected = hasSpaceConnector(agent);
  const openPicker = bridge?.pickSpaceDocuments ?? bridge?.pickSpaceDocument;
  const multiple = !!bridge?.pickSpaceDocuments;
  const [available, setAvailable] = useState(false);
  const request = useRef<symbol | null>(null);
  const latest = useRef({references, select});
  useLayoutEffect(() => { latest.current = {references, select}; });
  useLayoutEffect(() => {
    return () => { request.current = null; };
  }, [bridge, openPicker, scope, connected, agentKey, chatId]);

  useEffect(() => {
    setAvailable(false);
    if (!bridge || !openPicker) return;
    let generation = 0;
    let retry: number | undefined;
    const check = () => {
      const current = ++generation;
      window.clearTimeout(retry);
      const load = async (attempt = 0) => {
        const response = await bridge.getCapabilities();
        if (generation !== current) return;
        // The surface registration can finish shortly after the first mount.
        const active = response.ok && response.capabilities.includes("workpanel.space.pick-document");
        if (!active && attempt < 2 && (response.ok || response.error.code === "surface_unavailable")) {
          retry = window.setTimeout(() => void load(attempt + 1).catch(failed), 200);
        } else {
          setAvailable(active);
        }
      };
      const failed = () => { if (generation === current) setAvailable(false); };
      void load().catch(failed);
    };
    check();
    window.addEventListener("focus", check);
    return () => {
      generation++;
      window.clearTimeout(retry);
      window.removeEventListener("focus", check);
    };
  }, [bridge, openPicker, scope]);

  if (!available || !bridge || !openPicker) return undefined;

  const explain = () => warn(t("composer.spaceDocument.connect"));
  return {
    connected,
    selectedCount: multiple ? references.filter(isSpaceDocumentReference).length : undefined,
    explain,
    async pick() {
      if (!connected) return explain();
      if (request.current) return;
      const id = request.current = Symbol();
      try {
        // Older Desktop hosts are paired with a single-document Platform.
        // Keep replacement semantics on that path, including cancellation.
        const result = await openPicker.call(bridge);
        if (request.current !== id) return;
        if (result?.ok !== true) return warn(t("composer.spaceDocument.unavailable"));
        const files = multiple ? result.documents : result.document ? [result.document] : undefined;
        if (files === undefined) return;
        if (!Array.isArray(files)) return warn(t("composer.spaceDocument.invalid"));
        if (!files.length) return;
        if (files.length > MAX_SPACE_REFERENCES) return warn(t("composer.spaceDocument.limit"));
        for (const file of files) {
          if (!file || typeof file.location !== "string" || file.location.length > 8192 || typeof file.editable !== "boolean")
            return warn(t("composer.spaceDocument.invalid"));
        }
        const next = mergeSpaceDocumentReferences(multiple ? latest.current.references : [], files.map(file => ({
          type: "space_document", id: file.id, name: file.name,
          meta: {agentKey, chatId, location: file.location, editable: file.editable},
        })));
        if (typeof next === "string") return warn(t(next));
        latest.current.select(next);
      } catch {
        if (request.current === id) warn(t("composer.spaceDocument.unavailable"));
      } finally {
        if (request.current === id) request.current = null;
      }
    },
  };
}
