/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Simulate } from "react-dom/test-utils";
import {
  ApiError, getAgent, getChats, getProjectTree, getProjectChanges,
  type ProjectTreeEntry, type ProjectTreeResponse,
} from "@/shared/data";
import { ProjectConsole } from "./ProjectConsole";
import type { ProjectRouteState } from "../lib/projectRoute";

jest.mock("@/shared/data", () => ({
  getAgent: jest.fn(), getChats: jest.fn(), getProjectTree: jest.fn(),
  getProjectChanges: jest.fn(), getProjectDiff: jest.fn(),
  ApiError: class extends Error {
    status: number | undefined;
    constructor(message: string, details: { status?: number } = {}) {
      super(message);
      this.status = details.status;
    }
  },
}));
jest.mock("antd", () => ({
  Dropdown: ({ children, menu, trigger }: any) => (
    <div data-dropdown data-trigger={Array.isArray(trigger) ? trigger.join(",") : ""}>
      {children}
      {(menu?.items || []).map((item: any) => (
        <button
          key={item.key}
          type="button"
          disabled={Boolean(item.disabled)}
          onClick={() => menu.onClick?.({ key: item.key })}
        >
          {item.icon}
          {item.label}
        </button>
      ))}
    </div>
  ),
  Spin: () => <span role="status">Loading</span>,
  Select: ({ value, options, onChange, className }: any) => (
    <select className={className} value={value || ""} onChange={(event) => onChange(event.target.value)}>
      <option value="" />
      {options.map((option: any) => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
  ),
}));
jest.mock("@/shared/i18n", () => {
  const t = (key: string) => key;
  return { t, useI18n: () => ({ t }) };
});
jest.mock("@/shared/ui/MaterialIcon", () => ({
  MaterialIcon: ({ name, className }: { name: string; className?: string }) => (
    <span data-material-icon={name} className={className} />
  ),
}));
jest.mock("@/shared/ui/UiButton", () => ({
  UiButton: ({ children, variant, size, iconOnly, ...props }: any) => <button {...props}>{children}</button>,
}));
jest.mock("@/features/viewers/components/ContentViewerPanel", () => ({
  ContentViewerPanel: ({ target }: any) => <div data-preview={target.path}>{target.path}</div>,
}));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const response = <T,>(data: T) => ({ status: 200, code: 0, msg: "success", data });
const entry = (path: string, kind: ProjectTreeEntry["kind"] = "file"): ProjectTreeEntry => ({
  name: path.split("/").pop()!, path, kind, accessible: true,
});
const tree = (entries: ProjectTreeEntry[], path = "", nextCursor?: string) => response<ProjectTreeResponse>({
  agentKey: "project", mode: "CODER", workspaceName: "Project", path,
  revision: "revision", entries, nextCursor,
});

describe("project files page", () => {
  let root: Root;
  let container: HTMLDivElement;
  const onStateChange = jest.fn();
  const rows = () => [...container.querySelectorAll<HTMLElement>(".project-tree-row")].map((row) => row.title);
  const clickRow = async (path: string) => {
    await act(async () => container.querySelector<HTMLButtonElement>(`.project-tree-row[title="${path}"]`)!.click());
  };
  const toggleHidden = async (checked: boolean) => {
    const label = checked ? "project.tree.showHidden" : "project.tree.hideHidden";
    const button = [...container.querySelectorAll<HTMLButtonElement>("[data-dropdown] button")]
      .find((item) => item.textContent === label)!;
    await act(async () => button.click());
  };
  const mount = async (route: ProjectRouteState = { agentKey: "project" }) => {
    await act(async () => root.render(<ProjectConsole route={route} onStateChange={onStateChange} />));
  };

  beforeEach(() => {
    jest.mocked(getAgent).mockReset().mockResolvedValue(response({
      key: "project", name: "Project", mode: "CODER", workspaceDir: "/work/project",
      tools: [], skills: [], connectors: [], controls: [], meta: {},
    }));
    jest.mocked(getChats).mockReset().mockResolvedValue(response([]));
    jest.mocked(getProjectTree).mockReset().mockResolvedValue(tree([entry("README.md")]));
    jest.mocked(getProjectChanges).mockReset();
    onStateChange.mockClear();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it("removes project switching and keeps the two Chat/Run context controls", async () => {
    await mount();
    expect(container.querySelector(".project-agent-select")).toBeNull();
    expect(container.querySelector(".project-agent-cards")).toBeNull();
    expect(container.querySelectorAll("select")).toHaveLength(2);
    expect(getAgent).toHaveBeenCalledWith("project");
    expect(getChats).toHaveBeenCalledWith({ agentKey: "project", limit: 20 });
  });

  it("requires an explicit project context and offers no project picker", async () => {
    await mount({});
    expect(container.textContent).toContain("project.page.missingContext");
    expect(container.querySelector("select")).toBeNull();
    expect(container.querySelector("button")).toBeNull();
    expect(getAgent).not.toHaveBeenCalled();
    expect(getProjectTree).not.toHaveBeenCalled();
  });

  it("toggles nested dotfiles without changing API parameters or closing their preview", async () => {
    jest.mocked(getProjectTree).mockImplementation(async ({ path }) => path === "src"
      ? tree([entry("src/.local"), entry("src/index.ts")], "src")
      : tree([entry(".git", "directory"), entry("src", "directory"), entry(".env"), entry("README.md")]));
    await mount();
    expect(container.querySelector(".project-filter-trigger")!.getAttribute("data-active")).toBe("false");
    expect(rows()).toEqual(["src", "README.md"]);
    await clickRow("src");
    expect(rows()).toEqual(["src", "src/index.ts", "README.md"]);
    await toggleHidden(true);
    expect(rows()).toEqual([".git", "src", "src/.local", "src/index.ts", ".env", "README.md"]);
    await clickRow(".env");
    expect(container.querySelector('[data-preview=".env"]')).not.toBeNull();
    await toggleHidden(false);
    expect(rows()).not.toContain(".env");
    expect(container.querySelector('[data-preview=".env"]')).not.toBeNull();
    expect(getProjectTree).toHaveBeenCalledTimes(2);
    expect(getProjectTree).toHaveBeenNthCalledWith(1, { agentKey: "project", path: undefined, cursor: undefined, limit: 200 }, expect.anything());
  });

  it("reads past a page containing only hidden entries and retains them for the toggle", async () => {
    jest.mocked(getProjectTree)
      .mockResolvedValueOnce(tree([entry(".git", "directory")], "", "next"))
      .mockResolvedValueOnce(tree([entry("README.md")]));
    await mount();
    expect(rows()).toEqual(["README.md"]);
    expect(getProjectTree).toHaveBeenNthCalledWith(2, { agentKey: "project", path: undefined, cursor: "next", limit: 200 }, expect.anything());
    await toggleHidden(true);
    expect(rows()).toEqual([".git", "README.md"]);
  });

  it("bounds hidden-only pagination and allows loading the next batch", async () => {
    jest.mocked(getProjectTree).mockImplementation(async ({ cursor }) => {
      const page = Number(cursor || 0);
      return page < 5 ? tree([entry(`.hidden${page}`)], "", String(page + 1)) : tree([entry("visible.txt")]);
    });
    await mount();
    expect(getProjectTree).toHaveBeenCalledTimes(5);
    expect(rows()).toEqual([]);
    await act(async () => container.querySelector<HTMLButtonElement>(".project-tree-load-more")!.click());
    expect(rows()).toEqual(["visible.txt"]);
    await toggleHidden(true);
    expect(rows()).toHaveLength(6);
  });

  it("reloads from the first page when a hidden-only batch encounters a stale cursor", async () => {
    jest.mocked(getProjectTree)
      .mockResolvedValueOnce(tree([entry(".git", "directory")], "", "stale"))
      .mockRejectedValueOnce(new ApiError("directory changed", { status: 409 }))
      .mockResolvedValueOnce(tree([entry("current.txt")]));
    await mount();
    expect(rows()).toEqual(["current.txt"]);
    expect(getProjectTree).toHaveBeenCalledTimes(3);
    expect(jest.mocked(getProjectTree).mock.calls[2][0].cursor).toBeUndefined();
  });

  it("finishes a refresh with an unchanged revision without losing cached pages", async () => {
    jest.mocked(getProjectTree)
      .mockResolvedValueOnce(tree([entry(".git", "directory")], "", "next"))
      .mockResolvedValueOnce(tree([entry("README.md")]))
      .mockResolvedValueOnce(tree([entry(".git", "directory")], "", "next"));
    await mount();
    await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="project.action.refresh"]')!.click());
    expect(container.querySelector(".project-tree-status")).toBeNull();
    expect(rows()).toEqual(["README.md"]);
    await toggleHidden(true);
    expect(rows()).toEqual([".git", "README.md"]);
  });

  it("does not accept a late directory response from a previous project", async () => {
    let resolveTree!: (value: Awaited<ReturnType<typeof getProjectTree>>) => void;
    jest.mocked(getProjectTree).mockReturnValueOnce(new Promise((resolve) => { resolveTree = resolve; }));
    await mount();
    const oldSignal = jest.mocked(getProjectTree).mock.calls[0][1]!.signal!;
    jest.mocked(getAgent).mockResolvedValue(response({
      key: "other", name: "Other", mode: "CODER", workspaceDir: "/work/other",
      tools: [], skills: [], connectors: [], controls: [], meta: {},
    }));
    await mount({ agentKey: "other" });
    await act(async () => resolveTree(tree([entry("old.txt")])));
    expect(oldSignal.aborted).toBe(true);
    expect(rows()).toEqual(["README.md"]);
  });

  it("renders FileIcon for files, toggles open/closed folder icons, and keeps symlink icons", async () => {
    jest.mocked(getProjectTree).mockImplementation(async ({ path }) => path === "src"
      ? tree([entry("src/index.ts")], "src")
      : tree([entry("src", "directory"), entry("README.md"), entry("link", "symlink")]));
    await mount();

    const dirRow = () => container.querySelector<HTMLButtonElement>('.project-tree-row[title="src"]')!;
    const fileRow = container.querySelector<HTMLButtonElement>('.project-tree-row[title="README.md"]')!;
    const symlinkRow = container.querySelector<HTMLButtonElement>('.project-tree-row[title="link"]')!;

    expect(dirRow().querySelector('[data-material-icon="folder_fill"]')).not.toBeNull();
    expect(dirRow().querySelector('[data-material-icon="folder_open_fill"]')).toBeNull();

    const fileImg = fileRow.querySelector<HTMLImageElement>('img[alt="README.md"]');
    expect(fileImg).not.toBeNull();
    expect(fileImg!.getAttribute("width")).toBe("16");
    expect(fileImg!.getAttribute("height")).toBe("16");
    expect(fileRow.querySelector('[data-material-icon="description"]')).toBeNull();

    expect(symlinkRow.querySelector('[data-material-icon="git_fork"]')).not.toBeNull();

    await clickRow("src");
    expect(dirRow().querySelector('[data-material-icon="folder_open_fill"]')).not.toBeNull();
    expect(dirRow().querySelector('[data-material-icon="folder_fill"]')).toBeNull();

    await clickRow("src");
    expect(dirRow().querySelector('[data-material-icon="folder_fill"]')).not.toBeNull();
    expect(dirRow().querySelector('[data-material-icon="folder_open_fill"]')).toBeNull();

    const filterInput = container.querySelector<HTMLInputElement>(".project-filter input")!;
    await act(async () => {
      filterInput.value = "readme";
      Simulate.change(filterInput);
    });
    const searchRow = container.querySelector<HTMLButtonElement>('.project-search-row[title="README.md"]')!;
    const searchImg = searchRow.querySelector<HTMLImageElement>('img[alt="README.md"]');
    expect(searchImg).not.toBeNull();
    expect(searchImg!.getAttribute("width")).toBe("16");
    expect(searchImg!.getAttribute("height")).toBe("16");
    expect(searchRow.querySelector('[data-material-icon="description"]')).toBeNull();

    await act(async () => searchRow.click());
    const tabLabel = container.querySelector<HTMLButtonElement>(
      '.project-open-tab[title="README.md"] .project-open-tab-label',
    )!;
    const tabImg = tabLabel.querySelector<HTMLImageElement>('img[alt="README.md"]');
    expect(tabImg).not.toBeNull();
    expect(tabImg!.getAttribute("width")).toBe("14");
    expect(tabImg!.getAttribute("height")).toBe("14");
    expect(tabLabel.querySelector(".project-open-tab-name")?.textContent).toBe("README.md");
  });

  it("supports closing current, right, other, and all tabs from the tab context menu", async () => {
    jest.mocked(getProjectTree).mockResolvedValue(
      tree([entry("a.ts"), entry("b.ts"), entry("c.ts")]),
    );
    await mount();

    const tabPaths = () =>
      [...container.querySelectorAll<HTMLElement>(".project-open-tab")].map((tab) => tab.title);
    const activeTabPath = () =>
      container.querySelector<HTMLElement>(".project-open-tab.is-active")?.title || "";
    const tabDropdown = (path: string) =>
      container.querySelector<HTMLElement>(`.project-open-tab[title="${path}"]`)!.closest<HTMLElement>("[data-dropdown]")!;
    const menuButton = (path: string, label: string) =>
      [...tabDropdown(path).querySelectorAll<HTMLButtonElement>("button")]
        .find((button) => button.textContent === label)!;

    await clickRow("a.ts");
    await clickRow("b.ts");
    await clickRow("c.ts");

    expect(tabPaths()).toEqual(["a.ts", "b.ts", "c.ts"]);
    expect(activeTabPath()).toBe("c.ts");
    expect(tabDropdown("a.ts").getAttribute("data-trigger")).toBe("contextMenu");
    expect(menuButton("a.ts", "project.tabs.closeCurrent")).toBeDefined();
    expect(menuButton("a.ts", "project.tabs.closeCurrent").querySelector('[data-material-icon="close"]')).not.toBeNull();
    expect(menuButton("a.ts", "project.tabs.closeRight").querySelector('[data-material-icon="tab_close_right"]')).not.toBeNull();
    expect(menuButton("a.ts", "project.tabs.closeOthers").querySelector('[data-material-icon="tab_close_others"]')).not.toBeNull();
    expect(menuButton("a.ts", "project.tabs.closeAll").querySelector('[data-material-icon="tab_close_all"]')).not.toBeNull();
    expect(menuButton("a.ts", "project.tabs.closeRight").disabled).toBe(false);
    expect(menuButton("a.ts", "project.tabs.closeOthers").disabled).toBe(false);
    expect(menuButton("a.ts", "project.tabs.closeAll").disabled).toBe(false);
    expect(menuButton("c.ts", "project.tabs.closeRight").disabled).toBe(true);

    await act(async () => menuButton("b.ts", "project.tabs.closeRight").click());
    expect(tabPaths()).toEqual(["a.ts", "b.ts"]);
    expect(activeTabPath()).toBe("b.ts");

    await clickRow("c.ts");
    expect(tabPaths()).toEqual(["a.ts", "b.ts", "c.ts"]);
    await act(async () => menuButton("a.ts", "project.tabs.closeOthers").click());
    expect(tabPaths()).toEqual(["a.ts"]);
    expect(activeTabPath()).toBe("a.ts");
    expect(menuButton("a.ts", "project.tabs.closeRight").disabled).toBe(true);
    expect(menuButton("a.ts", "project.tabs.closeOthers").disabled).toBe(true);

    await clickRow("b.ts");
    await act(async () => menuButton("a.ts", "project.tabs.closeCurrent").click());
    expect(tabPaths()).toEqual(["b.ts"]);
    expect(activeTabPath()).toBe("b.ts");

    await act(async () => menuButton("b.ts", "project.tabs.closeAll").click());
    expect(tabPaths()).toEqual([]);
    expect(activeTabPath()).toBe("");
    expect(container.textContent).toContain("project.empty.selectFile");
  });

  it("renders sticky parent directories on scroll, supports jump and collapse, and hides during search", async () => {
    jest.mocked(getProjectTree).mockImplementation(async ({ path }) => {
      if (path === "src") return tree([entry("src/main", "directory")], "src");
      if (path === "src/main") return tree([entry("src/main/file.ts")], "src/main");
      return tree([entry("src", "directory"), entry("README.md")]);
    });
    await mount();
    await clickRow("src");
    await clickRow("src/main");

    const scrollEl = container.querySelector<HTMLDivElement>(".project-tree-scroll")!;
    Object.defineProperty(scrollEl, "clientHeight", { configurable: true, value: 400 });
    let scrollTopValue = 0;
    Object.defineProperty(scrollEl, "scrollTop", {
      configurable: true,
      get: () => scrollTopValue,
      set: (value: number) => {
        scrollTopValue = value;
      },
    });
    const makeRect = (top: number, bottom: number): DOMRect => ({
      x: 0,
      y: top,
      left: 0,
      top,
      right: 280,
      bottom,
      width: 280,
      height: bottom - top,
      toJSON: () => ({}),
    });
    scrollEl.getBoundingClientRect = () => makeRect(0, 400);

    const bounds: Record<string, [number, number]> = {
      src: [0, 320],
      "src/main": [27, 260],
    };
    const mockGroupRects = () => {
      scrollEl.querySelectorAll<HTMLElement>(".project-tree-group").forEach((group) => {
        const key = group.dataset.dirPath || "";
        const pair = bounds[key];
        if (!pair) return;
        group.getBoundingClientRect = () => makeRect(pair[0] - scrollTopValue, pair[1] - scrollTopValue);
      });
    };
    const dispatchScroll = async (nextTop: number) => {
      mockGroupRects();
      scrollTopValue = nextTop;
      await act(async () => {
        scrollEl.dispatchEvent(new Event("scroll"));
        await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
      });
    };

    await dispatchScroll(80);
    const stickyRows = () => [...container.querySelectorAll<HTMLElement>(".project-tree-sticky-row")];
    expect(stickyRows().map((item) => item.dataset.stickyPath)).toEqual(["src", "src/main"]);
    expect(stickyRows()[0].style.paddingLeft).toBe("8px");
    expect(stickyRows()[1].style.paddingLeft).toBe("24px");
    expect(stickyRows()[0].querySelector('[data-material-icon="folder_open_fill"]')).not.toBeNull();
    expect(stickyRows()[1].querySelector('[data-material-icon="folder_open_fill"]')).not.toBeNull();

    // Clicking the main area of the second sticky directory jumps back to its aligned top.
    await act(async () => {
      stickyRows()[1].querySelector<HTMLButtonElement>(".project-tree-sticky-main")!.click();
    });
    expect(scrollTopValue).toBe(0);

    // Scroll back down and collapse the deepest sticky directory via its toggle button.
    await dispatchScroll(80);
    expect(stickyRows().map((item) => item.dataset.stickyPath)).toEqual(["src", "src/main"]);
    await act(async () => {
      stickyRows()[1].querySelector<HTMLButtonElement>(".project-tree-sticky-toggle")!.click();
    });
    expect(scrollTopValue).toBe(0);
    await dispatchScroll(80);
    expect(stickyRows().map((item) => item.dataset.stickyPath)).toEqual(["src"]);

    // Entering a search query hides the sticky overlay.
    const filterInput = container.querySelector<HTMLInputElement>(".project-filter input")!;
    await act(async () => {
      filterInput.value = "readme";
      Simulate.change(filterInput);
    });
    expect(stickyRows()).toHaveLength(0);
  });
});
