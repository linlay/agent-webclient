import React from "react";
import { readDesktopBridges } from "@/features/transport/lib/desktopBridge";
import { AGENT_WEBCLIENT_BRIDGE_VERSION } from "@/shared/contracts/generated/agentWebclientBridge";
import { isDesktopAppMode } from "@/shared/utils/routing";
import { resolveDesktopDocumentSource } from "../lib/desktopDocumentOpen";
import type { ViewerTarget } from "../lib/viewerTarget";

interface LocalPreview {
  key: string;
  url?: string;
  failed?: boolean;
}

// The frame needs its own origin to load the offline engine. Never grant this
// sandbox configuration to a web URL, parent-origin Blob or raw content route.
function isOfficeFrameUrl(value: unknown): value is string {
  if (typeof value !== "string" || !/^(?:cutej|zenmind)-local-file:\/\//u.test(value)) return false;
  try {
    const url = new URL(value);
    return url.href === value && !url.username && !url.password && !url.port &&
      /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/iu.test(url.hostname) &&
      url.pathname === "/viewer" && !value.includes("?") && !value.includes("#");
  } catch {
    return false;
  }
}

export function useDesktopOfficePreview(
  target: ViewerTarget, chatId: string, readKey: string, isOffice: boolean | undefined,
) {
  const source = isDesktopAppMode() ? resolveDesktopDocumentSource(target) : null;
  const path = source?.kind === "workspace-file" ? source.path
    : source && source.kind !== "html-draft" && source.chatId === chatId ? source.relativePath : "";
  const bridge = /\.(?:docx?|xlsx?|pptx?)$/iu.test(path) ? readDesktopBridges().workPanel : null;
  const key = source && bridge?.previewDocumentOffice && isOffice !== false
    ? readKey : "";
  const [result, setResult] = React.useState<LocalPreview>();
  const [fileActionsKey, setFileActionsKey] = React.useState("");
  const current = result?.key === key ? result : undefined;

  React.useEffect(() => { setFileActionsKey(""); }, [key]);

  React.useEffect(() => {
    setResult(undefined);
    // Wait for this request's authorized metadata, including on refresh.
    if (!key || !isOffice || !source || !bridge?.previewDocumentOffice) return;
    let disposed = false;
    const prepare = async () => {
      let capability = await bridge.getCapabilities();
      // A newly created document guest can briefly precede its registration.
      for (const delay of [150, 300]) {
        if (disposed || capability.ok || capability.error.code !== "surface_unavailable") break;
        await new Promise<void>(resolve => window.setTimeout(resolve, delay));
        if (disposed) return;
        capability = await bridge.getCapabilities();
      }
      if (disposed) return;
      if (!capability.ok || !capability.capabilities.includes("workpanel.document.preview-office")) {
        setResult({ key });
        return;
      }
      const preview = await bridge.previewDocumentOffice!({ version: AGENT_WEBCLIENT_BRIDGE_VERSION, source });
      if (disposed) return;
      if (!preview.ok || !isOfficeFrameUrl(preview.url)) {
        setResult({ key, failed: true });
        return;
      }
      setResult({ key, url: preview.url });
    };
    void prepare().catch(() => {
      if (!disposed) setResult({ key, failed: true });
    });
    return () => { disposed = true; };
    // Route builders may return a new target on every render. The key contains
    // the full semantic source as well as the document read/refresh identity.
  }, [key, isOffice, bridge]);

  return {
    loading: Boolean(key && !current),
    url: current?.url,
    failed: current?.failed,
    showFile: Boolean(key && fileActionsKey === key),
    toggleFile: () => setFileActionsKey(value => value === key ? "" : key),
  };
}
