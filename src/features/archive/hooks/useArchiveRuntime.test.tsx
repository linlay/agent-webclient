/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { useArchiveRuntime } from "@/features/archive/hooks/useArchiveRuntime";
import { t } from "@/shared/i18n";

const mockSignals = new Map<string, () => void>();
jest.mock("@/features/transport/hooks/useRefreshSignals", () => ({
  usePushSignal: (type: string, callback: () => void) => mockSignals.set(type, callback),
  useReconnectSignal: (callback: () => void) => mockSignals.set("reconnect", callback),
}));

const mockGetArchives = jest.fn();
const mockSearchArchives = jest.fn();
const mockGetArchive = jest.fn();
const mockRestoreArchives = jest.fn();
const mockDeleteArchive = jest.fn();
const mockModalConfirm = jest.fn();

jest.mock("@/shared/data", () => ({
  getArchives: (...args: unknown[]) => mockGetArchives(...args),
  getAgents: async () => ({ data: [] }),
  searchArchives: (...args: unknown[]) => mockSearchArchives(...args),
  getArchive: (chatId: string) => mockGetArchive(chatId),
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

const flushList = () => act(async () => { jest.advanceTimersByTime(200); });

async function renderProbe(onReady: (runtime: ArchiveRuntime) => void) {
  function Probe() {
    onReady(useArchiveRuntime({ active: true, showAgentFilter: true }));
    return null;
  }
  const root = createRoot(document.createElement("div"));
  await act(async () => root.render(<Probe />));
  await flushList();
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
  const { onOk } = mockModalConfirm.mock.lastCall![0];
  await act(async () => onOk());
}

beforeEach(() => {
  mockSignals.clear();
  mockSearchArchives.mockReset();
  mockGetArchive.mockReset();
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

describe("archive detail selection", () => {
  let runtime: ArchiveRuntime;
  let root: ReturnType<typeof createRoot>;
  const pending = new Map<string, (error?: Error) => void>();
  function Route({ selectedChatId }: { selectedChatId: string }) {
    runtime = useArchiveRuntime({
      active: true, showAgentFilter: true, selectedChatId, onSelectedChatIdChange: jest.fn(),
    });
    return null;
  }
  const select = (id: string) => act(async () => root.render(<Route selectedChatId={id} />));
  const finish = (id: string, error?: Error) => act(async () => pending.get(id)!(error));

  beforeEach(() => {
    root = createRoot(document.createElement("div"));
    pending.clear();
    mockGetArchive.mockImplementation((chatId: string) => new Promise((resolve, reject) => {
      pending.set(chatId, (error) => error ? reject(error) : resolve({ data: { chatId } }));
    }));
  });
  afterEach(async () => { await act(async () => root.unmount()); });

  it("ignores late results and does not refetch when the navigation callback changes", async () => {
    await select("a");
    await select("b");
    await select("b");
    await finish("b");
    await finish("a");
    expect(runtime.detail?.chatId).toBe("b");
    expect(mockGetArchive.mock.calls).toEqual([["a"], ["b"]]);
    await select("c");
    expect(runtime.detail).toBeNull();
    await select("");
    await finish("c");
    expect(runtime.detail).toBeNull();
    expect(runtime.loadingDetail).toBe(false);
  });

  it("ignores stale errors and allows retrying the current failure", async () => {
    await select("a");
    await select("b");
    await act(async () => runtime.selectChat("b"));
    expect(mockGetArchive).toHaveBeenCalledTimes(2);
    await finish("a", new Error("stale"));
    expect(runtime.loadingDetail).toBe(true);
    expect(mockDispatch).not.toHaveBeenCalled();
    await finish("b", new Error("current"));
    expect(runtime.loadingDetail).toBe(false);
    expect(mockDispatch).toHaveBeenCalledWith({ type: "APPEND_DEBUG", line: "[archive detail error] current" });
    await act(async () => runtime.selectChat("b"));
    expect(mockGetArchive.mock.calls).toEqual([["a"], ["b"], ["b"]]);
    await finish("b");
    expect(runtime.detail?.chatId).toBe("b");
  });
});

describe("archive list requests", () => {
  let runtime: ArchiveRuntime;
  let root: ReturnType<typeof createRoot>;
  function deferRead(request: jest.Mock) {
    let finish!: (data: unknown) => void;
    request.mockReturnValueOnce(new Promise((resolve, reject) => {
      finish = (data) => data instanceof Error ? reject(data) : resolve({ data });
    }));
    return (data: unknown) => act(async () => finish(data));
  }
  const search = async (query: string) => {
    await act(async () => runtime.setQuery(query));
    await flushList();
  };
  beforeEach(async () => {
    root = await renderProbe((next) => { runtime = next; });
  });
  afterEach(async () => { await act(async () => root.unmount()); });

  it.each(["chat.archived", "archive.restored", "archive.deleted", "reconnect"])(
    "coalesces refreshes on %s", async (signal) => {
      mockSignals.get(signal)!();
      mockSignals.get("archive.deleted")!();
      await flushList();
      expect(mockGetArchives).toHaveBeenCalledTimes(2);
    },
  );

  it("keeps the latest search rows and count when results arrive backwards", async () => {
    const finishOld = deferRead(mockSearchArchives);
    mockSearchArchives.mockResolvedValueOnce({ data: { results: [archiveRow("new", "a", 2)], count: 7 } });
    await search("old");
    await search("new");
    await finishOld({ results: [archiveRow("old", "a", 1)], count: 1 });
    expect(runtime.items.map((item) => item.chatId)).toEqual(["new"]);
    expect(runtime.totalCount).toBe(7);
  });

  it("ignores a failed manual refresh while another search is loading", async () => {
    const finishRefresh = deferRead(mockGetArchives);
    await act(async () => runtime.refresh());
    expect(mockGetArchives).toHaveBeenCalledTimes(2);
    const finishSearch = deferRead(mockSearchArchives);
    await search("new");
    await finishRefresh(new Error("stale"));
    expect(runtime.loadingList).toBe(true);
    expect(mockDispatch).not.toHaveBeenCalled();
    await finishSearch({ results: [], count: 0 });
    expect(runtime.loadingList).toBe(false);
  });

  it("stops outdated pagination during debounce and preserves the current selection", async () => {
    mockGetArchive.mockResolvedValue({ data: { chatId: "selected" } });
    await act(async () => runtime.selectChat("selected"));
    const finishPage = deferRead(mockGetArchives);
    mockSignals.get("reconnect")!();
    await flushList();
    await act(async () => runtime.setAgentFilter("b"));
    await finishPage({ items: [archiveRow("old", "a", 1)], total: 2 });
    expect(mockGetArchives).toHaveBeenCalledTimes(2);
    expect(runtime.selected).toBe("selected");
    await flushList();
    expect(mockGetArchives).toHaveBeenLastCalledWith(expect.objectContaining({ agentKey: "b" }));
  });

  it("clears selection only after a successful push reload confirms the chat is gone", async () => {
    mockGetArchive.mockResolvedValue({ data: { chatId: "selected" } });
    await act(async () => runtime.selectChat("selected"));
    mockGetArchives.mockRejectedValueOnce(new Error("offline"));
    mockSignals.get("archive.deleted")!();
    await flushList();
    expect(runtime.selected).toBe("selected");
    mockSignals.get("reconnect")!();
    await flushList();
    expect(runtime.selected).toBe("");
  });
});

describe("archive operations", () => {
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
    root = await renderProbe((next) => { runtime = next; });
  });
  afterEach(async () => { await act(async () => root.unmount()); });

  it.each([false, undefined, true])("removes a selected chat only on confirmed deletion (deleted=%s)", async (deleted) => {
    mockGetArchive.mockResolvedValueOnce({ data: { chatId: "a1" } });
    await act(async () => runtime.selectChat("a1"));
    mockDeleteArchive.mockResolvedValueOnce({ data: { chatId: "a1", deleted } });
    runtime.deleteSelected("a1");
    await confirmLastDialog();

    expect(mockDeleteArchive.mock.calls).toEqual([[{ chatId: "a1" }]]);
    expect(ids()).toEqual(deleted ? ["a2", "b1"] : ["a1", "a2", "b1"]);
    expect(runtime.totalCount).toBe(deleted ? 2 : 3);
    expect(runtime.selected).toBe(deleted ? "" : "a1");
    expect(runtime.detail).toEqual(deleted ? null : { chatId: "a1" });
    expect(runtime.resultText).toBe(deleted ? "" : t("archive.delete.failed"));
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

  it.each([false, undefined, new Error("still busy")])("keeps failed rows in a group (%s)", async (failure) => {
    mockDeleteArchive.mockResolvedValueOnce({ data: { deleted: true } });
    if (failure instanceof Error) mockDeleteArchive.mockRejectedValueOnce(failure);
    else mockDeleteArchive.mockResolvedValueOnce({ data: { deleted: failure } });
    runtime.deleteGroup("agent_a");
    await confirmLastDialog();

    expect(mockDeleteArchive.mock.calls.map(([item]) => item.chatId)).toEqual(["a1", "a2"]);
    expect(ids()).toEqual(["a2", "b1"]);
    expect(runtime.totalCount).toBe(2);
    expect(runtime.resultText).toBe(
      t("archive.group.deleteResultWithFailures", { success: 1, failed: 1 }),
    );
  });

  it.each([
    ["restoreGroup", "agent_a", mockRestoreArchives],
    ["deleteSelected", "a1", mockDeleteArchive],
  ] as const)("keeps rows and rejects the dialog on %s network errors", async (action, key, request) => {
    request.mockRejectedValueOnce(new Error("network"));
    runtime[action](key);
    await expect(confirmLastDialog()).rejects.toThrow("network");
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

  function deferMutation(request: jest.Mock) {
    let finish!: (data: unknown) => void;
    request.mockReturnValueOnce(new Promise((resolve) => {
      finish = (data) => resolve({ data });
    }));
    return (data: unknown) => finish(data);
  }

  it.each([
    ["deleteSelected", "archive.deleted", mockDeleteArchive, { chatId: "a1", deleted: true }],
    ["restoreSelected", "archive.restored", mockRestoreArchives, { results: [restored("a1")] }],
  ] as const)("does not double-decrement totalCount when %s finishes after a push refresh", async (action, signal, request, payload) => {
    const finish = deferMutation(request);
    runtime[action]("a1");
    const { onOk } = mockModalConfirm.mock.lastCall![0];
    const pending = onOk();

    mockGetArchives.mockResolvedValueOnce({
      data: {
        items: [archiveRow("a2", "agent_a", 200), archiveRow("b1", "agent_b", 100)],
        total: 2,
      },
    });
    mockSignals.get(signal)!();
    await flushList();
    expect(ids()).toEqual(["a2", "b1"]);
    expect(runtime.totalCount).toBe(2);

    await act(async () => {
      finish(payload);
      await pending;
    });
    expect(ids()).toEqual(["a2", "b1"]);
    expect(runtime.totalCount).toBe(2);
  });

  it.each([
    ["deleteSelected", mockDeleteArchive, { chatId: "a1", deleted: true }],
    ["restoreSelected", mockRestoreArchives, { results: [restored("a1")] }],
  ] as const)("does not decrement totalCount of a newer search result when %s finishes", async (action, request, payload) => {
    mockGetArchive.mockResolvedValueOnce({ data: { chatId: "a1" } });
    await act(async () => runtime.selectChat("a1"));

    const finish = deferMutation(request);
    runtime[action]("a1");
    const { onOk } = mockModalConfirm.mock.lastCall![0];
    const pending = onOk();

    mockSearchArchives.mockResolvedValueOnce({
      data: { results: [archiveRow("b1", "agent_b", 100)], count: 7 },
    });
    await act(async () => runtime.setQuery("b"));
    await flushList();
    expect(ids()).toEqual(["b1"]);
    expect(runtime.totalCount).toBe(7);

    await act(async () => {
      finish(payload);
      await pending;
    });
    expect(ids()).toEqual(["b1"]);
    expect(runtime.totalCount).toBe(7);
    expect(runtime.selected).toBe("");
  });

  it.each(["deleteGroup", "restoreGroup"] as const)(
    "only decrements totalCount by rows still present when %s finishes after a partial refresh",
    async (action) => {
      let finishMutation!: () => void;
      if (action === "deleteGroup") {
        const finishFirst = deferMutation(mockDeleteArchive);
        const finishSecond = deferMutation(mockDeleteArchive);
        finishMutation = () => {
          finishFirst({ chatId: "a1", deleted: true });
          finishSecond({ chatId: "a2", deleted: true });
        };
      } else {
        const finish = deferMutation(mockRestoreArchives);
        finishMutation = () => finish({ results: [restored("a1"), restored("a2")] });
      }

      runtime[action]("agent_a");
      const { onOk } = mockModalConfirm.mock.lastCall![0];
      const pending = onOk();

      mockGetArchives.mockResolvedValueOnce({
        data: {
          items: [archiveRow("a2", "agent_a", 200), archiveRow("b1", "agent_b", 100)],
          total: 2,
        },
      });
      mockSignals.get(action === "deleteGroup" ? "archive.deleted" : "archive.restored")!();
      await flushList();
      expect(ids()).toEqual(["a2", "b1"]);
      expect(runtime.totalCount).toBe(2);

      await act(async () => {
        finishMutation();
        await pending;
      });
      expect(ids()).toEqual(["b1"]);
      expect(runtime.totalCount).toBe(1);
    },
  );
});
