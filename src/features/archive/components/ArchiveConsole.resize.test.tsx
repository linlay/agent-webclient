/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { ArchiveConsole } from "@/features/archive/components/ArchiveConsole";

const mockResizeOptions: {
  onResizeStart?: () => void;
  onResize?: (delta: number) => void;
} = {};

const mockGetArchive = jest.fn(async (chatId: string) => ({ data: { chatId } }));
const mockContext = {
  state: { workerIndexByKey: new Map(), workerSelectionKey: "" },
  dispatch: jest.fn(),
};
jest.mock("@/app/state/AppContext", () => ({ useAppContext: () => mockContext }));
jest.mock("@/features/transport/hooks/useRefreshSignals", () => ({
  usePushSignal: jest.fn(),
  useReconnectSignal: jest.fn(),
}));
jest.mock("@/shared/data", () => ({
  getAgents: async () => ({ data: [] }),
  getArchives: async () => ({ data: { items: [], total: 0 } }),
  getArchive: (chatId: string) => mockGetArchive(chatId),
}));

jest.mock("@/features/archive/components/ArchiveListPane", () => ({
  ArchiveListPane: (props: { onSelect?: (chatId: string) => void }) =>
    require("react").createElement(
      "div",
      { "data-testid": "list-pane" },
      require("react").createElement(
        "button",
        {
          type: "button",
          "data-testid": "select-chat",
          onClick: () => props.onSelect?.("chat_1"),
        },
        "select",
      ),
    ),
}));

jest.mock("@/features/archive/components/ArchiveDetailPane", () => ({
  ArchiveDetailPane: () =>
    require("react").createElement("div", { "data-testid": "detail-pane" }),
}));

jest.mock("@/shared/ui/usePanelResize", () => ({
  usePanelResize: (options: typeof mockResizeOptions) => {
    Object.assign(mockResizeOptions, options);
    return { handlePointerDown: jest.fn() };
  },
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

beforeEach(() => {
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    writable: true,
    value: 1000,
  });
  mockGetArchive.mockClear();
});

afterEach(() => {
  document.body.innerHTML = "";
});

async function renderConsole(selectedChatId?: string) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<React.StrictMode><ArchiveConsole selectedChatId={selectedChatId} /></React.StrictMode>);
  });
  return { container, root };
}

async function drag(delta: number) {
  await act(async () => {
    mockResizeOptions.onResizeStart?.();
    mockResizeOptions.onResize?.(delta);
  });
}

function listColumnWidth(container: HTMLElement): string {
  const consoleElement = container.querySelector(
    ".archive-console",
  ) as HTMLElement;
  return consoleElement.style.getPropertyValue("--archive-list-col");
}

test("clamps the list width between its minimum and half the viewport", async () => {
  const { container, root } = await renderConsole("chat_1");
  expect(mockGetArchive.mock.calls).toEqual([["chat_1"]]);

  await drag(-400);
  expect(listColumnWidth(container)).toBe("280px");

  await drag(200);
  expect(listColumnWidth(container)).toBe("480px");

  // Dragging past half the viewport only clamps the split; it never expands
  // the list over the detail pane.
  await drag(600);
  expect(listColumnWidth(container)).toBe("500px");
  expect(container.querySelector('[data-testid="detail-pane"]')).not.toBeNull();

  await act(async () => root.unmount());
});

test("keeps the split and loads detail only once when selecting the same chat", async () => {
  const { container, root } = await renderConsole();

  const select = container.querySelector<HTMLButtonElement>('[data-testid="select-chat"]')!;
  await act(async () => select.click());
  await act(async () => select.click());

  expect(mockGetArchive.mock.calls).toEqual([["chat_1"]]);
  expect(container.querySelector('[data-testid="detail-pane"]')).not.toBeNull();
  expect(container.querySelector('[data-testid="list-pane"]')).not.toBeNull();

  await act(async () => root.unmount());
});
