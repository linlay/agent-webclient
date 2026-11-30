import { readFileSync } from "node:fs";
import { join } from "node:path";

function source(fileName: string): string {
  return readFileSync(join(__dirname, fileName), "utf8");
}

describe("independent conversation surface layout contracts", () => {
  it("keeps Agent free of embedded right sidebar and terminal dock", () => {
    expect(source("AgentChatShell.tsx")).not.toMatch(/RightSidebar|TerminalDock/);
  });

  it("keeps Copilot free of embedded panels, BTW and terminal dock", () => {
    expect(source("CopilotShell.tsx")).not.toMatch(
      /RightSidebar|DebugDrawer|SidePanel|BtwProvider|TerminalDock/,
    );
  });

  it("reserves top-bar actions space for the Desktop native Copilot close button", () => {
    const copilotStyles = readFileSync(
      join(__dirname, "CopilotLayout.module.css"),
      "utf8",
    );

    expect(copilotStyles).toMatch(
      /:global\(\.layout-copilot\):global\(\.is-desktop-copilot-host\) :global\(\.copilot-topbar-actions\)\s*\{[\s\S]*?margin-right:\s*30px;/,
    );
  });

  it("centers the mobile top-bar title through symmetric side slots", () => {
    const mobileStyles = readFileSync(
      join(__dirname, "MobileLayout.module.css"),
      "utf8",
    );
    const railWidth = /:global\(\.nav-left\)\s*\{[^}]*[;\s]width:\s*(\d+)px/.exec(mobileStyles)?.[1];
    const actionsWidth =
      /:global\(\.mobile-topbar-actions\)\s*\{[^}]*width:\s*(\d+)px/.exec(mobileStyles)?.[1];

    expect(railWidth).toBeDefined();
    expect(actionsWidth).toBe(railWidth);
    expect(mobileStyles).toMatch(
      /:global\(\.mobile-topbar-actions\)\s*\{[^}]*justify-content:\s*flex-end;/,
    );
  });

  it("matches the mobile top-bar action gap to the viewport inset", () => {
    const mobileStyles = readFileSync(
      join(__dirname, "MobileLayout.module.css"),
      "utf8",
    );
    const topBarPadding = Number(
      /:global\(\.top-nav\)\s*\{[^}]*padding:\s*env\([^)]*\)\s+(\d+)px/.exec(mobileStyles)?.[1],
    );
    const buttonSize = Number(
      /:global\(\.mobile-header-action\.ui-btn\)\s*\{[^}]*flex:\s*0 0 (\d+)px/.exec(mobileStyles)?.[1],
    );
    const iconSize = Number(
      /:global\(\.mobile-header-action\)\s+:global\(\.material-icon\)[^{]*\{[^}]*width:\s*(\d+)px/.exec(mobileStyles)?.[1],
    );
    const actionGap = Number(
      /:global\(\.mobile-topbar-actions\)\s*\{[^}]*gap:\s*(\d+)(?:px)?;/.exec(mobileStyles)?.[1],
    );

    expect(topBarPadding).toBeGreaterThan(0);
    expect(buttonSize).toBeGreaterThan(0);
    expect(iconSize).toBeGreaterThan(0);
    // 图标在按钮内各内缩一半：图标之间与图标到屏幕边缘的空隙要一样宽。
    const iconInset = (buttonSize - iconSize) / 2;
    expect(topBarPadding + iconInset).toBe(actionGap + iconInset * 2);
  });

  it("lets the mobile title take the left slot slack before truncating", () => {
    const mobileStyles = readFileSync(
      join(__dirname, "MobileLayout.module.css"),
      "utf8",
    );
    const navLeftRule =
      /:global\(\.nav-left\)\s*\{([^}]*)\}/.exec(mobileStyles)?.[1] ?? "";
    const nameRule =
      /:global\(\.current-worker-name\)\s*\{([^}]*)\}/.exec(mobileStyles)?.[1] ?? "";

    // 左侧槽位只有一枚按钮：空间不足时先收缩让出留白，但不小于按钮本身。
    expect(navLeftRule).toMatch(/flex:\s*0\s+[1-9]\d*\s+auto/);
    expect(navLeftRule).toMatch(/min-width:\s*40px/);
    // 名称没有固定宽度上限，只有真正放不下时才省略。
    expect(nameRule).not.toMatch(/max-width:\s*\d/);
  });

  it("makes the whole app shell the file drop surface on route shells", () => {
    // Neither route shell has a conversation column, so the composer hint and
    // the drop receiver live on the shell root instead of only the composer.
    for (const fileName of ["AgentChatShell.tsx", "CopilotShell.tsx"]) {
      const shell = source(fileName);
      expect(shell).toMatch(/useConversationFileDropTarget\(\)/);
      expect(shell).toMatch(/data-file-drop-surface=/);
      expect(shell).toMatch(/\{\.\.\.fileDrop\.handlers\}/);
    }
  });
});
