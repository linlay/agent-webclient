/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { useArchiveRuntime } from "@/features/archive/hooks/useArchiveRuntime";
import { t } from "@/shared/i18n";

const mockPushHandlers = new Map<string, Set<() => void>>();
const mockReconnectHandlers = new Set<() => void>();

jest.mock("@/features/transport/hooks/useRefreshSignals", () => ({
  usePushSignal: (type: string, callback: () => void) => {
    let handlers = mockPushHandlers.get(type);
    if (!handlers) {
      handlers = new Set();
      mockPushHandlers.set(type, handlers);
    }
    handlers.add(callback);
  },
  useReconnectSignal: (callback: () => void) => {
    mockReconnectHandlers.add(callback);
  },
}));

const mockGetArchives = jest.fn();
const mockRestoreArchives = jest.fn();
const mockDeleteArchive = jest.fn();
const mockModalConfirm = jest.fn();

jest.mock("@/shared/data", () => ({
  getArchives: (...args: unknown[]) => mockGetArchives(...args),
  getAgents: async () => ({ data: [] }),
  searchArchives: jest.fn(),
  getArchive: jest.fn(),
  restoreArchives: (...args: unknown[]) => mockRestoreArchives(...args),
  deleteArchive: (...args: unknown[]) => mockDeleteArchive(...args),
}));

jest.mock("antd", () => ({
  Modal: { confirm: (...args: unknown[]) => mockModalConfirm(...args) },
}));

// Stable references matter: the hook memoizes loaders on `dispatch` and the
// state slices, so a fresh object per render would loop the load effect.
const mockState = {
  workerIndexByKey: new Map(),
  workerSelectionKey: "",
};
const mockDispatch = jest.fn();

jest.mock("@/app/state/AppContext", () => ({
  useAppContext: () => ({ state: mockState, dispatch: mockDispatch }),
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

type ArchiveRuntime = ReturnType<typeof useArchiveRuntime>;

function Probe({ onReady }: { onReady?: (runtime: ArchiveRuntime) => void }) {
  const runtime = useArchiveRuntime({ active: true, showAgentFilter: true });
  onReady?.(runtime);
  return null;
}

async function renderProbe(onReady?: (runtime: ArchiveRuntime) => void) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<Probe onReady={onReady} />);
  });
  // The initial list load is debounced by 180ms.
  await act(async () => {
    jest.advanceTimersByTime(200);
  });
  return root;
}

function archiveRow(chatId: string, agentKey: string, timestamp: number) {
  return {
    chatId,
    chatName: chatId,
    agentKey,
    createdAt: timestamp,
    updatedAt: timestamp,
    lastRunAt: timestamp,
    archivedAt: timestamp,
  };
}

async function confirmLastDialog() {
  const options = mockModalConfirm.mock.calls.at(-1)?.[0] as {
    onOk: () => Promise<void>;
  };
  await act(async () => {
    await options.onOk();
  });
}

beforeEach(() => {
  mockPushHandlers.clear();
  mockReconnectHandlers.clear();
  mockGetArchives.mockReset();
  mockGetArchives.mockResolvedValue({ data: { items: [], total: 0 } });
  mockRestoreArchives.mockReset();
  mockDeleteArchive.mockReset();
  mockModalConfirm.mockReset();
  mockDispatch.mockClear();
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
  document.body.innerHTML = "";
});

describe("useArchiveRuntime archive invalidation", () => {
  it("reloads the archive list when a Chat is archived elsewhere", async () => {
    const root = await renderProbe();
    expect(mockGetArchives).toHaveBeenCalledTimes(1);

    const handlers = mockPushHandlers.get("chat.archived");
    expect(handlers?.size).toBeGreaterThan(0);
    await act(async () => {
      handlers?.forEach((handler) => handler());
      jest.advanceTimersByTime(200);
    });

    expect(mockGetArchives).toHaveBeenCalledTimes(2);
    await act(async () => root.unmount());
  });

  it("reloads when an archive is restored or deleted in another surface", async () => {
    const root = await renderProbe();

    await act(async () => {
      mockPushHandlers.get("archive.restored")?.forEach((handler) => handler());
      mockPushHandlers.get("archive.deleted")?.forEach((handler) => handler());
      jest.advanceTimersByTime(200);
    });

    // One debounced reload covers both frames.
    expect(mockGetArchives).toHaveBeenCalledTimes(2);
    await act(async () => root.unmount());
  });

  it("reloads after a reconnect that may have missed archive pushes", async () => {
    const root = await renderProbe();

    await act(async () => {
      mockReconnectHandlers.forEach((handler) => handler());
      jest.advanceTimersByTime(200);
    });

    expect(mockGetArchives).toHaveBeenCalledTimes(2);
    await act(async () => root.unmount());
  });

  it("reloads the list through the toolbar refresh action", async () => {
    let runtime: ArchiveRuntime | undefined;
    const root = await renderProbe((next) => {
      runtime = next;
    });
    expect(mockGetArchives).toHaveBeenCalledTimes(1);

    await act(async () => {
      runtime?.refresh();
    });

    expect(mockGetArchives).toHaveBeenCalledTimes(2);
    await act(async () => root.unmount());
  });
});

describe("useArchiveRuntime group operations", () => {
  let runtime: ArchiveRuntime;
  let root: ReturnType<typeof createRoot>;
  const ids = () => runtime.items.map((item) => item.chatId);
  const restored = (chatId: string) => ({
    chatId,
    success: true,
    summary: { chatId, chatName: chatId, agentKey: "agent_a" },
  });

  beforeEach(async () => {
    const items = [
      archiveRow("a1", "agent_a", 100),
      archiveRow("a2", "agent_a", 200),
      archiveRow("b1", "agent_b", 100),
    ];
    mockGetArchives.mockResolvedValueOnce({ data: { items, total: items.length } });
    root = await renderProbe((next) => {
      runtime = next;
    });
  });

  afterEach(async () => {
    await act(async () => root.unmount());
  });

  it("restores every archived chat in an unfiltered agent group", async () => {
    mockRestoreArchives.mockResolvedValueOnce({
      data: { results: [restored("a1"), restored("a2")] },
    });
    expect(runtime.items).toHaveLength(3);
    runtime.restoreGroup("agent_a");
    expect(mockModalConfirm).toHaveBeenCalledTimes(1);
    await confirmLastDialog();

    expect(mockRestoreArchives).toHaveBeenCalledWith({ chatIds: ["a1", "a2"] });
    expect(ids()).toEqual(["b1"]);
    expect(mockDispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "UPSERT_CHAT" }));
    expect(runtime.resultText).toBe(t("archive.group.restoreResult", { success: 2 }));
  });

  it("deletes the unfiltered agent group and keeps failed rows", async () => {
    mockDeleteArchive.mockResolvedValueOnce({ data: { deleted: true } })
      .mockRejectedValueOnce(new Error("still busy"));
    runtime.deleteGroup("agent_a");
    await confirmLastDialog();

    expect(mockDeleteArchive.mock.calls.map(([item]) => item.chatId)).toEqual(["a1", "a2"]);
    expect(ids()).toEqual(["a2", "b1"]);
    expect(runtime.resultText).toBe(
      t("archive.group.deleteResultWithFailures", { success: 1, failed: 1 }),
    );
  });

  it("leaves the group untouched when the restore request fails", async () => {
    mockRestoreArchives.mockRejectedValueOnce(new Error("network"));
    runtime.restoreGroup("agent_a");
    await act(async () => {
      await expect(mockModalConfirm.mock.calls[0][0].onOk()).rejects.toThrow("network");
    });
    expect(ids()).toEqual(["a1", "a2", "b1"]);
  });

  const dateFilters = ["setArchivedRange", "setCreatedRange", "setLastRunRange"] as const;
  describe.each(dateFilters)("%s", (setRange) => {
    beforeEach(async () => {
      await act(async () => runtime[setRange]([null, 100]));
      expect(ids()).toEqual(["a1", "b1"]);
    });

    it("keeps deletion scoped to the rows shown when the dialog opened", async () => {
      mockDeleteArchive.mockResolvedValue({ data: { deleted: true } });
      runtime.deleteGroup("agent_a");
      expect(mockModalConfirm.mock.calls[0][0].content).toBe(
        t("archive.group.deleteConfirm.content", { agent: "agent_a", count: 1 }),
      );
      await act(async () => runtime.resetFilters());
      await confirmLastDialog();
      expect(mockDeleteArchive.mock.calls).toEqual([[{ chatId: "a1" }]]);
      expect(ids()).toEqual(["a2", "b1"]);
    });

    it("confirms and restores only visible chats in the chosen group", async () => {
      mockRestoreArchives.mockResolvedValueOnce({ data: { results: [restored("a1")] } });
      runtime.restoreGroup("agent_a");
      expect(mockModalConfirm.mock.calls[0][0].content).toBe(
        t("archive.group.restoreConfirm.content", { agent: "agent_a", count: 1 }),
      );
      await confirmLastDialog();
      expect(mockRestoreArchives.mock.calls).toEqual([[{ chatIds: ["a1"] }]]);
      await act(async () => runtime.resetFilters());
      expect(ids()).toEqual(["a2", "b1"]);
    });
  });

  it("skips confirmation when no rows in the group are visible", async () => {
    await act(async () => runtime.setArchivedRange([150, null]));
    expect(ids()).toEqual(["a2"]);
    runtime.deleteGroup("agent_b");
    runtime.restoreGroup("agent_b");
    expect(mockModalConfirm).not.toHaveBeenCalled();
  });
});
