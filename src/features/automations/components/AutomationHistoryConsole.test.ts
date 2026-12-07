import fs from "node:fs";
import path from "node:path";

function readSource(relativePath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relativePath), "utf8");
}

describe("AutomationHistoryConsole architecture", () => {
  const consoleSource = readSource(
    "src/features/automations/components/AutomationHistoryConsole.tsx",
  );
  const historySource = readSource(
    "src/features/automations/components/AutomationExecutionHistory.tsx",
  );
  const runtimeSource = readSource(
    "src/features/automations/hooks/useAutomationHistoryRuntime.ts",
  );

  it("keeps the console as feature composition without direct data access", () => {
    expect(consoleSource).toContain("<AutomationListPane");
    expect(consoleSource).toContain("<AutomationExecutionHistory");
    expect(consoleSource).toContain("<AutomationEditorDrawer");
    expect(consoleSource).toContain("<AutomationExecutionDrawer");
    expect(consoleSource).not.toContain('from "@/shared/data"');
  });

  it("owns list, pagination, push refresh and CRUD in the domain runtime", () => {
    expect(runtimeSource).toContain("getAutomations");
    expect(runtimeSource).toContain("getAutomationExecutions");
    expect(runtimeSource).toContain("mergeAutomationExecutionPages");
    expect(runtimeSource).toContain('types: [');
    expect(runtimeSource).toContain('"automation.execution.completed"');
    expect(runtimeSource).toContain("toggleAutomation");
    expect(runtimeSource).toContain("createAutomation");
    expect(runtimeSource).toContain("deleteAutomation");
    expect(runtimeSource).toContain("triggerAutomation");
  });

  it("guards late list/detail responses and debounces viewer refresh", () => {
    expect(runtimeSource).toContain("request !== listRequestRef.current");
    expect(runtimeSource).toContain("request !== executionRequestRef.current");
    expect(runtimeSource).toContain(
      "executionId === viewerExecutionRef.current?.id",
    );
    expect(runtimeSource).toContain(
      "setViewerRefreshRevision((revision) => revision + 1)",
    );
  });

  it("keeps Run now in the detail menu and opens execution details on row click", () => {
    expect(historySource).toContain('key: "trigger"');
    expect(historySource).toContain("automationConsole.action.triggerNow");
    expect(historySource).toContain("selectedTriggering");
    expect(historySource).toContain("onView(item, event.currentTarget)");
    expect(historySource).not.toContain("viewAction");
    expect(historySource).not.toContain("useNavigate");
  });
});

describe("Automation execution viewer contracts", () => {
  const drawerSource = readSource(
    "src/features/automations/components/AutomationExecutionDrawer.tsx",
  );
  const drawerStyles = readSource(
    "src/features/automations/components/AutomationExecutionDrawer.module.css",
  );
  it("opens a local right drawer without navigating away", () => {
    expect(drawerSource).toContain("<Drawer");
    expect(drawerSource).toContain('placement="right"');
    expect(drawerSource).not.toContain("useNavigate");
  });

  it("keeps a definite flex height chain through swipeCloseSurface so virtualized chat preview renders", () => {
    const drawerBodyRule =
      /\.drawer\s+:global\(\.ant-drawer-body\)\s*\{([^}]*)\}/.exec(drawerStyles)?.[1] ?? "";
    const swipeSurfaceRule =
      /\.swipeCloseSurface\s*\{([^}]*)\}/.exec(drawerStyles)?.[1] ?? "";
    const tabsRule =
      /\.tabs\s*\{([^}]*)\}/.exec(drawerStyles)?.[1] ?? "";

    expect(drawerBodyRule).toMatch(/display:\s*flex\s*;/);
    expect(drawerBodyRule).toMatch(/flex-direction:\s*column\s*;/);
    expect(drawerBodyRule).toMatch(/min-height:\s*0\s*;/);

    expect(swipeSurfaceRule).toMatch(/display:\s*flex\s*;/);
    expect(swipeSurfaceRule).toMatch(/flex-direction:\s*column\s*;/);
    expect(swipeSurfaceRule).toMatch(/height:\s*100%\s*;/);
    expect(swipeSurfaceRule).toMatch(/min-height:\s*0\s*;/);
    expect(swipeSurfaceRule).not.toMatch(/min-height:\s*100%\s*;/);

    expect(tabsRule).toMatch(/height:\s*100%\s*;/);
    expect(tabsRule).toMatch(/min-height:\s*0\s*;/);
  });
});
