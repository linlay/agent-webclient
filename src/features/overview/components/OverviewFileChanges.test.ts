/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { OverviewContentView } from "./OverviewPanel";
import { createInitialState } from "@/app/state/state";
import { I18nProvider } from "@/shared/i18n";
import type { OverviewRunInfo } from "@/features/overview/lib/overviewRunInfo";

const mockGetFileHistory = jest.fn();
jest.mock("@/features/surfaces/hooks/useOpenTarget", () => ({
  useOpenTarget: () => jest.fn(),
}));
jest.mock("@/shared/data", () => ({
  getFileHistory: (...args: unknown[]) => mockGetFileHistory(...args),
}));

const makeRunInfo = (runId: string, chatId = "chat-1"): OverviewRunInfo => ({
  chatId,
  runId,
  agent: "Developer",
  model: "model-x",
  reasoning: "high",
  status: "completed",
  active: false,
  startedAt: 1_000,
  finishedAt: 2_000,
  context: null,
});

describe("overview file changes turn views and deletes", () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeAll(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  });

  beforeEach(() => {
    mockGetFileHistory.mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  const renderView = async (
    statePatch: Partial<ReturnType<typeof createInitialState>>,
    runId = "run_2",
  ) => {
    const state = {
      ...createInitialState(),
      chatId: "chat-1",
      rightSidebarOpen: true,
      ...statePatch,
    };
    await act(async () => {
      root.render(
        React.createElement(
          I18nProvider,
          { locale: "en-US", persistLocale: false },
          React.createElement(OverviewContentView, {
            state,
            runInfo: makeRunInfo(runId, state.chatId),
            isCoder: true,
          }),
        ),
      );
    });
  };

  it("renders a flat list without scope toggle or turn headers when only one turn changed files", async () => {
    await renderView(
      {
        events: [
          { type: "request.query", chatId: "chat-1", runId: "run_1", message: "Init readme", timestamp: 100 },
        ],
        fileChanges: [
          {
            runId: "run_1",
            filePath: "/workspace/README.md",
            addedLines: 10,
            deletedLines: 0,
            editedLines: 0,
            operationCount: 1,
            lastUpdatedAt: 110,
          },
        ],
      },
      "run_1",
    );

    expect(container.querySelector(".right-sidebar-file-change-scope")).toBeNull();
    expect(container.querySelector(".right-sidebar-file-change-run-group")).toBeNull();
    const collapseText = container.querySelector(".right-sidebar-file-change-collapse")?.textContent || "";
    expect(collapseText).toContain("README.md");
    expect(collapseText).not.toContain("run_1");
  });

  it("defaults to grouped all-turns view, expands current turn, toggles older turns, and switches to current turn", async () => {
    await renderView(
      {
        events: [
          { type: "request.query", chatId: "chat-1", runId: "run_1", message: "First change", timestamp: 100 },
          { type: "request.query", chatId: "chat-1", runId: "run_2", message: "Second change", timestamp: 200 },
          { type: "request.query", chatId: "chat-1", runId: "run_3", message: "Question only", timestamp: 300 },
        ],
        fileChanges: [
          {
            runId: "run_1",
            filePath: "/workspace/first.ts",
            addedLines: 3,
            deletedLines: 1,
            editedLines: 1,
            operationCount: 1,
            lastUpdatedAt: 110,
          },
          {
            runId: "run_2",
            filePath: "/workspace/second.ts",
            addedLines: 5,
            deletedLines: 0,
            editedLines: 0,
            operationCount: 1,
            lastUpdatedAt: 210,
          },
        ],
      },
      "run_2",
    );

    const groups = [...container.querySelectorAll(".right-sidebar-file-change-run-group")];
    expect(groups).toHaveLength(2);
    expect(groups[0].getAttribute("data-run-id")).toBe("run_2");
    const group0Head = groups[0].querySelector(".right-sidebar-file-change-run-head")!;
    expect(group0Head.getAttribute("aria-expanded")).toBe("true");
    expect(group0Head.querySelector("svg, .material-symbols-outlined, .material-icons")).toBeNull();
    expect(group0Head.querySelector(".right-sidebar-file-change-stats")).toBeNull();
    expect(groups[0].textContent).toContain("Turn 2");
    expect(groups[0].textContent).toContain("Current");
    expect(groups[0].textContent).toContain("second.ts");

    const group1Head = groups[1].querySelector<HTMLButtonElement>(".right-sidebar-file-change-run-head")!;
    expect(group1Head.getAttribute("aria-expanded")).toBe("false");
    expect(group1Head.querySelector("svg, .material-symbols-outlined, .material-icons")).toBeNull();
    expect(group1Head.querySelector(".right-sidebar-file-change-stats")).toBeNull();
    expect(groups[1].textContent).toContain("Turn 1");
    expect(groups[1].textContent).not.toContain("first.ts");

    await act(async () => {
      group1Head.click();
    });
    expect(group1Head.getAttribute("aria-expanded")).toBe("true");
    expect(groups[1].textContent).toContain("first.ts");

    const sectionHead = [...container.querySelectorAll(".right-sidebar-overview-section-collapsible-head")]
      .find((el) => el.textContent?.includes("Code changes"))!;
    expect(sectionHead.querySelector(".right-sidebar-file-change-stats")).toBeNull();
    const currentItem = [...container.querySelectorAll<HTMLElement>(".right-sidebar-file-change-scope .ant-segmented-item")]
      .find((el) => el.textContent === "Current turn")!;
    await act(async () => currentItem.click());
    expect(container.querySelector(".right-sidebar-file-change-run-group")).toBeNull();
    expect(container.textContent).toContain("second.ts");
    expect(container.textContent).not.toContain("first.ts");

    // Current turn with no edits shows empty notice and allows switching back to all turns.
    await renderView(
      {
        events: [
          { type: "request.query", chatId: "chat-1", runId: "run_1", message: "First change", timestamp: 100 },
          { type: "request.query", chatId: "chat-1", runId: "run_2", message: "Second change", timestamp: 200 },
          { type: "request.query", chatId: "chat-1", runId: "run_3", message: "Question only", timestamp: 300 },
        ],
        fileChanges: [
          {
            runId: "run_1",
            filePath: "/workspace/first.ts",
            addedLines: 3,
            deletedLines: 1,
            editedLines: 1,
            operationCount: 1,
            lastUpdatedAt: 110,
          },
          {
            runId: "run_2",
            filePath: "/workspace/second.ts",
            addedLines: 5,
            deletedLines: 0,
            editedLines: 0,
            operationCount: 1,
            lastUpdatedAt: 210,
          },
        ],
      },
      "run_3",
    );
    expect(container.textContent).toContain("No code changes in current turn");
    const viewAllBtn = [...container.querySelectorAll("button")].find((btn) =>
      btn.textContent?.includes("View all turns"),
    )!;
    await act(async () => viewAllBtn.click());
    expect(container.querySelectorAll(".right-sidebar-file-change-run-group")).toHaveLength(2);
  });

  it("renders deleted badge and unavailable message without fetching history for permanent or directory deletes", async () => {
    await renderView(
      {
        fileChanges: [
          {
            runId: "run_1",
            filePath: "/workspace/secret.bin",
            addedLines: 0,
            deletedLines: 0,
            editedLines: 0,
            operationCount: 1,
            lastUpdatedAt: 100,
            operation: "delete",
            deleteMode: "permanent",
          },
          {
            runId: "run_1",
            filePath: "/workspace/old-dir",
            addedLines: 0,
            deletedLines: 0,
            editedLines: 0,
            operationCount: 1,
            lastUpdatedAt: 90,
            operation: "delete",
            isDirectory: true,
          },
        ],
      },
      "run_1",
    );

    const badges = container.querySelectorAll(".right-sidebar-file-change-deleted-badge");
    expect(badges).toHaveLength(2);
    expect(badges[0].textContent).toBe("Deleted");

    const headers = [...container.querySelectorAll<HTMLElement>(".right-sidebar-file-change-collapse .ant-collapse-header")];
    await act(async () => {
      headers[0].click();
    });
    await act(async () => {
      headers[1].click();
    });

    expect(mockGetFileHistory).not.toHaveBeenCalled();
    expect(container.textContent).toContain("File deleted; no diff snapshot available");
    expect(container.textContent).toContain("Directory deleted; diff preview is unavailable");
  });
});
