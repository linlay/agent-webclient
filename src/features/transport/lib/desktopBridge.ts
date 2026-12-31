import type {
  AgentWebclientTerminalHostBridge,
  AgentWebclientWorkPanelBridge,
  DesktopPlatformFramePort,
} from "@/shared/contracts/generated/agentWebclientBridge";
import {
  AGENT_WEBCLIENT_PLATFORM_FRAME_PORT_TRANSPORT_VERSION,
} from "@/shared/contracts/generated/agentWebclientBridge";
import { isDesktopAppMode } from "@/shared/utils/routing";
import { isPlatformBackendMode } from "@/shared/config/backendMode";

declare global {
  interface Window {
    __AGENT_WEBCLIENT_PLATFORM_FRAME_PORT__?: DesktopPlatformFramePort;
    __AGENT_WEBCLIENT_WORKPANEL_BRIDGE__?: AgentWebclientWorkPanelBridge;
    __AGENT_WEBCLIENT_TERMINAL_HOST__?: AgentWebclientTerminalHostBridge;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function hasMethods(value: unknown, methods: readonly string[]): boolean {
  if (!isRecord(value)) return false;
  return methods.every((method) => typeof value[method] === "function");
}

export function isDesktopPlatformFramePort(
  value: unknown,
): value is DesktopPlatformFramePort {
  return isRecord(value)
    && value.transportVersion === AGENT_WEBCLIENT_PLATFORM_FRAME_PORT_TRANSPORT_VERSION
    && hasMethods(value, ["createSession"]);
}

export function isDesktopWorkPanelBridge(
  value: unknown,
): value is AgentWebclientWorkPanelBridge {
  return hasMethods(value, ["getCapabilities", "openItem", "activateItem", "closeItem"]);
}

export function supportsDesktopNativeResource(
  value: AgentWebclientWorkPanelBridge | null | undefined,
): value is AgentWebclientWorkPanelBridge {
  return Boolean(value) && typeof (value as { openResource?: unknown }).openResource === "function";
}

export function readSpaceDocumentPreviewBridge() {
  if (typeof window === "undefined" || !window.location.pathname.startsWith("/agent/") ||
      !isDesktopAppMode() || !isPlatformBackendMode()) return null;
  const bridge = readDesktopBridges().workPanel;
  return typeof bridge?.openSpaceDocument === "function" ? bridge : null;
}

export function supportsDesktopNativeDocument(
  value: AgentWebclientWorkPanelBridge | null | undefined,
): value is AgentWebclientWorkPanelBridge {
  return Boolean(value) && typeof (value as { openDocument?: unknown }).openDocument === "function";
}

export function isDesktopTerminalHostBridge(
  value: unknown,
): value is AgentWebclientTerminalHostBridge {
  return isRecord(value)
    && value.version === 1
    && hasMethods(value, ["showContextMenu", "revealCwd"]);
}

export function readDesktopTerminalHostBridge(
  win: Window | undefined = typeof window !== "undefined" ? window : undefined,
): AgentWebclientTerminalHostBridge | null {
  if (!win) return null;
  const candidate = win.__AGENT_WEBCLIENT_TERMINAL_HOST__;
  return isDesktopTerminalHostBridge(candidate) ? candidate : null;
}

export function readDesktopBridges(): {
  platformFramePort: DesktopPlatformFramePort | null;
  workPanel: AgentWebclientWorkPanelBridge | null;
  platformFramePortIncompatible: boolean;
} {
  if (typeof window === "undefined") {
    return { platformFramePort: null, workPanel: null, platformFramePortIncompatible: false };
  }
  const platformFramePortCandidate = window.__AGENT_WEBCLIENT_PLATFORM_FRAME_PORT__;
  return {
    platformFramePort: isDesktopPlatformFramePort(platformFramePortCandidate)
      ? platformFramePortCandidate
      : null,
    workPanel: isDesktopWorkPanelBridge(window.__AGENT_WEBCLIENT_WORKPANEL_BRIDGE__)
      ? window.__AGENT_WEBCLIENT_WORKPANEL_BRIDGE__
      : null,
    platformFramePortIncompatible: Boolean(platformFramePortCandidate)
      && !isDesktopPlatformFramePort(platformFramePortCandidate),
  };
}
