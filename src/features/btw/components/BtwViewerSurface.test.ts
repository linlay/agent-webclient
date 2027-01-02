/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { RunCompletion } from "@/features/transport/contracts/realtimeTransport";
import {
  AGENT_WEBCLIENT_WORKPANEL_BTW_ACTION,
  AGENT_WEBCLIENT_WORKPANEL_BTW_VERSION,
} from "@/shared/contracts/generated/agentWebclientBridge";
import { initializeDesktopContextMenuBridge } from "@/shared/data/desktop/desktopContextMenu";
import { t } from "@/shared/i18n";
import { BtwTabView } from "./BtwTab";
import { BtwViewerSurface } from "./BtwViewerSurface";

const mockOwner = { kind: "agent", agentKey: "agent-a" } as const;
const mockRuns = { startBtw: jest.fn() };
const mockSuccess = jest.fn();
jest.mock("./BtwTab", () => ({ BtwTabView: jest.fn(() => null) }));
jest.mock("@/features/conversation/hooks/useChatSurfaceReplay", () => ({
  useChatSurfaceReplay: () => ({ status: "ready", snapshot: { owner: mockOwner } }),
}));
jest.mock("@/features/transport/hooks/useRealtimeTransport", () => ({
  useRealtimeTransport: () => ({ runs: mockRuns }),
  useRunTransport: () => mockRuns,
}));
jest.mock("@/shared/ui/useAppMessage", () => ({ useAppMessage: () => ({ success: mockSuccess }) }));
jest.mock("@/shared/data/desktop/desktopHostBridge", () => ({
  hasDesktopHostBridge: () => true,
  postDesktopHostMessage: jest.fn(),
}));

const onBtwIdClear = jest.fn();
const tab = () => jest.mocked(BtwTabView).mock.lastCall![0];
let root: Root;
let fromMain: (event: unknown, payload: unknown) => void;
let disconnect: () => void;
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function newBranch() {
  act(() => fromMain({}, {
    action: AGENT_WEBCLIENT_WORKPANEL_BTW_ACTION,
    version: AGENT_WEBCLIENT_WORKPANEL_BTW_VERSION,
    operation: "new-branch",
  }));
}

beforeEach(() => {
  jest.clearAllMocks();
  Object.assign(window, { electronAPI: {
    onFromMain: (_channel: string, listener: typeof fromMain) => { fromMain = listener; },
  } });
  disconnect = initializeDesktopContextMenuBridge();
  root = createRoot(document.createElement("div"));
  act(() => root.render(React.createElement(BtwViewerSurface, {
    chatId: "chat-a", initialBtwId: "btw-a", onBtwIdChange: jest.fn(), onBtwIdClear,
  })));
});

afterEach(() => {
  act(() => root.unmount());
  disconnect();
  Reflect.deleteProperty(window, "electronAPI");
});

it("clears the prior branch and confirms creation once while mounted", () => {
  expect(tab().session?.btwId).toBe("btw-a");
  newBranch();
  expect(tab().session?.btwId).toBe("");
  expect(onBtwIdClear).toHaveBeenCalledTimes(1);
  expect(mockSuccess).toHaveBeenCalledWith(t("btw.new.created"));

  act(() => root.render(null));
  newBranch();
  expect(onBtwIdClear).toHaveBeenCalledTimes(1);
  expect(mockSuccess).toHaveBeenCalledTimes(1);
});

it("keeps the active branch during a run and allows retry after completion", async () => {
  let finish!: (result: RunCompletion) => void;
  mockRuns.startBtw.mockReturnValueOnce({
    identity: Promise.resolve({ requestId: "req-a", chatId: "chat-a", runId: "run-a", owner: mockOwner }),
    completion: new Promise<RunCompletion>((resolve) => { finish = resolve; }),
    detach: jest.fn(),
  });
  act(() => tab().onDraftChange("follow up"));
  await act(async () => { tab().onSend(); });
  newBranch();
  expect(tab().session).toMatchObject({ status: "running", btwId: "btw-a" });
  expect(onBtwIdClear).not.toHaveBeenCalled();
  expect(mockSuccess).not.toHaveBeenCalled();

  await act(async () => { finish({ reason: "done", lastSeq: 1 }); });
  newBranch();
  expect(tab().session).toMatchObject({ status: "idle", btwId: "" });
  expect(onBtwIdClear).toHaveBeenCalledTimes(1);
  expect(mockSuccess).toHaveBeenCalledTimes(1);
});
