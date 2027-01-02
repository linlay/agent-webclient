import { getDocumentPreviewTabKey, type DocumentPreviewTabState } from "./documentPreview";
import { getViewerTargetKey, type ViewerTarget } from "./viewerTarget";
import {
  createInitialViewersState,
  reduceViewersState,
  restoreRightSidebarWorkspace,
  snapshotRightSidebarWorkspace,
  switchRightSidebarChat,
} from "./viewerState";

const target: ViewerTarget = { type: "file", agentKey: "coder", path: "report.xlsx", name: "report.xlsx", contentKind: "office" };
const preview: DocumentPreviewTabState = {
  key: getDocumentPreviewTabKey(target, "chat"), target, chatId: "chat",
  result: { previewId: "p1", sourceRevision: "r1", openMode: "iframe", url: "https://docs.test/s/p1", expiresAt: 12345 },
};

test("online preview has an independent tab and reuses the original identity across document revisions", () => {
  const original = reduceViewersState(createInitialViewersState(), { type: "OPEN_RIGHT_SIDEBAR", tab: "viewer", viewerTarget: target });
  const opened = reduceViewersState(original, { type: "OPEN_DOCUMENT_PREVIEW", preview });
  expect(opened.viewerTabs).toEqual([target]);
  expect(opened.rightSidebarOpenTab).toBe("documentPreview");
  const updated = { ...preview, result: { ...preview.result, sourceRevision: "r2", url: "https://docs.test/s/p2" } };
  const reopened = reduceViewersState(opened, { type: "OPEN_DOCUMENT_PREVIEW", preview: updated });
  expect(reopened.documentPreviewTabs).toEqual([updated]);
  const closed = reduceViewersState(reopened, { type: "CLOSE_DOCUMENT_PREVIEW", key: preview.key });
  expect(closed.documentPreviewTabs).toEqual([]);
  expect(closed.viewerTabs).toEqual([target]);
  expect(closed.rightSidebarOpenTab).toBe("viewer");
  expect(closed.activeViewerKey).toBe(getViewerTargetKey(target));
});

test("different owning chats and paths have distinct preview tabs while display metadata does not change identity", () => {
  const resource: ViewerTarget = { type: "resource", name: "report.xlsx", contentKind: "office", url: "@chat/artifacts/report.xlsx", downloadUrl: "@chat/artifacts/report.xlsx" };
  expect(getDocumentPreviewTabKey(resource, "a")).not.toBe(getDocumentPreviewTabKey(resource, "b"));
  expect(getDocumentPreviewTabKey(target, "a")).toBe(getDocumentPreviewTabKey({ ...target, name: "new title" }, "b"));
  expect(getDocumentPreviewTabKey(target, "a")).not.toBe(getDocumentPreviewTabKey({ ...target, path: "other/report.xlsx" }, "a"));
});

test("Desktop drops restored share links and their pins while preserving the original file", () => {
  const original = reduceViewersState(createInitialViewersState(), { type: "OPEN_RIGHT_SIDEBAR", tab: "viewer", viewerTarget: target });
  const opened = reduceViewersState(original, { type: "OPEN_DOCUMENT_PREVIEW", preview });
  const filePin = `viewer:${getViewerTargetKey(target)}`;
  const snapshot = snapshotRightSidebarWorkspace({
    ...opened, pinnedRightSidebarTabKeys: [filePin, `documentPreview:${preview.key}`],
  });
  const prior = globalThis.__AGENT_WEBCLIENT_RUNTIME_CONFIG__;
  try {
    globalThis.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = { DESKTOP_APP: true };
    const restored = restoreRightSidebarWorkspace(snapshot);
    expect(restored.viewerTabs).toEqual([target]);
    expect(restored.rightSidebarOpenTab).toBe("viewer");
    expect(restored.pinnedRightSidebarTabKeys).toEqual([filePin]);
    expect(restored.documentPreviewTabs).toEqual([]);
    expect(restored.activeDocumentPreviewKey).toBe("");
    expect(reduceViewersState(original, { type: "OPEN_DOCUMENT_PREVIEW", preview })).toBe(original);
    expect(restoreRightSidebarWorkspace({ ...snapshot, viewerTabs: [] }).rightSidebarOpenTab).toBe("overview");
  } finally {
    globalThis.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = prior;
  }
});

test("preview selection and closing preserve other tabs and return to overview when the original is closed", () => {
  const opened = reduceViewersState(createInitialViewersState(), { type: "OPEN_DOCUMENT_PREVIEW", preview });
  const other = { ...preview, key: "other-source" };
  const both = reduceViewersState(opened, { type: "OPEN_DOCUMENT_PREVIEW", preview: other });
  const selected = reduceViewersState(both, { type: "ACTIVATE_DOCUMENT_PREVIEW", key: preview.key });
  expect(selected.activeDocumentPreviewKey).toBe(preview.key);
  const closedInactive = reduceViewersState(selected, { type: "CLOSE_DOCUMENT_PREVIEW", key: other.key });
  expect(closedInactive.activeDocumentPreviewKey).toBe(preview.key);
  expect(closedInactive.rightSidebarOpenTab).toBe("documentPreview");
  const lastClosed = reduceViewersState(closedInactive, { type: "CLOSE_DOCUMENT_PREVIEW", key: preview.key });
  expect(lastClosed.rightSidebarOpenTab).toBe("overview");
  expect(lastClosed.activeDocumentPreviewKey).toBe("");
});

test("VIEW tabs coexist with files, reuse their identity, and update without stealing selection", () => {
  const original = reduceViewersState(createInitialViewersState(), { type: "OPEN_RIGHT_SIDEBAR", tab: "viewer", viewerTarget: target });
  const preview = { key: "view-1", chatId: "chat", runId: "run", payloadRaw: "{}" };
  const opened = reduceViewersState(original, { type: "OPEN_VIEW_PREVIEW", preview });
  expect(opened.viewerTabs).toEqual([target]);
  expect(opened.rightSidebarOpenTab).toBe("viewPreview");
  const reopened = reduceViewersState(opened, { type: "OPEN_VIEW_PREVIEW", preview });
  expect(reopened.viewPreviews).toEqual([preview]);
  const second = reduceViewersState(reopened, { type: "OPEN_VIEW_PREVIEW", preview: { ...preview, key: "view-2" } });
  const selected = reduceViewersState(second, { type: "ACTIVATE_VIEW_PREVIEW", key: "view-1" });
  const updated = reduceViewersState(selected, { type: "UPDATE_VIEW_PREVIEW", preview: { ...preview, key: "view-2", payloadRaw: "new" } });
  expect(updated.activeViewPreviewKey).toBe("view-1");
  const closedInactive = reduceViewersState(updated, { type: "CLOSE_VIEW_PREVIEW", key: "view-2" });
  expect(closedInactive.activeViewPreviewKey).toBe("view-1");
  const closed = reduceViewersState(closedInactive, { type: "CLOSE_VIEW_PREVIEW", key: "view-1" });
  expect(closed.rightSidebarOpenTab).toBe("overview");
  expect(closed.viewerTabs).toEqual([target]);
  expect(reduceViewersState(closed, { type: "UPDATE_VIEW_PREVIEW", preview })).toBe(closed);
});

test("isolates and restores right sidebar tabs per chatId", () => {
  const base = { ...createInitialViewersState(), chatId: "chat_a" };
  const fileA: ViewerTarget = { type: "file", agentKey: "coder", path: "a.ts", name: "a.ts", contentKind: "text" };
  const fileB: ViewerTarget = { type: "file", agentKey: "coder", path: "b.ts", name: "b.ts", contentKind: "text" };

  const withA = reduceViewersState(base, {
    type: "OPEN_RIGHT_SIDEBAR",
    tab: "viewer",
    viewerTarget: fileA,
  });
  const pinnedA = reduceViewersState(withA, {
    type: "TOGGLE_PIN_RIGHT_SIDEBAR_TAB",
    tabKey: `viewer:${getViewerTargetKey(fileA)}`,
  });

  // Switch chat_a -> chat_b
  const atB = {
    ...pinnedA,
    ...switchRightSidebarChat(pinnedA, "chat_a", "chat_b"),
    chatId: "chat_b",
  };
  expect(atB.viewerTabs).toEqual([]);
  expect(atB.pinnedRightSidebarTabKeys).toEqual([]);

  const withB = reduceViewersState(atB, {
    type: "OPEN_RIGHT_SIDEBAR",
    tab: "viewer",
    viewerTarget: fileB,
  });

  // Switch chat_b -> chat_a and confirm chat_a tabs and pin state are restored
  const backAtA = {
    ...withB,
    ...switchRightSidebarChat(withB, "chat_b", "chat_a"),
    chatId: "chat_a",
  };
  expect(backAtA.viewerTabs).toEqual([fileA]);
  expect(backAtA.pinnedRightSidebarTabKeys).toEqual([`viewer:${getViewerTargetKey(fileA)}`]);
  expect(backAtA.rightSidebarOpenTab).toBe("viewer");
});

test("closes other tabs while keeping pinned tabs and toggling overview visibility", () => {
  const file1: ViewerTarget = { type: "file", agentKey: "coder", path: "1.ts", name: "1.ts", contentKind: "text" };
  const file2: ViewerTarget = { type: "file", agentKey: "coder", path: "2.ts", name: "2.ts", contentKind: "text" };
  const file3: ViewerTarget = { type: "file", agentKey: "coder", path: "3.ts", name: "3.ts", contentKind: "text" };

  let state = createInitialViewersState();
  state = reduceViewersState(state, { type: "OPEN_RIGHT_SIDEBAR", tab: "viewer", viewerTarget: file1 });
  state = reduceViewersState(state, { type: "OPEN_RIGHT_SIDEBAR", tab: "viewer", viewerTarget: file2 });
  state = reduceViewersState(state, { type: "OPEN_RIGHT_SIDEBAR", tab: "viewer", viewerTarget: file3 });
  state = reduceViewersState(state, {
    type: "TOGGLE_PIN_RIGHT_SIDEBAR_TAB",
    tabKey: `viewer:${getViewerTargetKey(file1)}`,
  });

  const afterCloseOthers = reduceViewersState(state, {
    type: "CLOSE_OTHER_RIGHT_SIDEBAR_TABS",
    keepTabKey: `viewer:${getViewerTargetKey(file2)}`,
  });
  expect(afterCloseOthers.viewerTabs).toEqual([file1, file2]);
  expect(afterCloseOthers.rightSidebarOpenTab).toBe("viewer");

  const hiddenOverview = reduceViewersState(afterCloseOthers, {
    type: "SET_RIGHT_SIDEBAR_OVERVIEW_HIDDEN",
    hidden: true,
  });
  expect(hiddenOverview.overviewTabHidden).toBe(true);

  const restoredOverview = reduceViewersState(hiddenOverview, {
    type: "OPEN_RIGHT_SIDEBAR",
    tab: "overview",
  });
  expect(restoredOverview.overviewTabHidden).toBe(false);
});
