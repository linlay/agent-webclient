import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import fs from "node:fs";
import path from "node:path";
import { RegistryConsole } from "@/features/registries/components/RegistryConsole";
import { RegistryCapabilityIconTag } from "@/features/registries/components/RegistryListPane";
import {
  REGISTRY_FILE_EXTENSION,
  defaultRegistryFileName,
  defaultRegistryFileStem,
  filterRegistryItems,
  findRegistryFileConflict,
  listItemOwnerLabel,
  normalizeRegistryFileStem,
  readDraftKey,
  registryFileStem,
  resolveRegistryFileName,
  normalizeToolToSummary,
  readToolKind,
  readToolSourceCategory,
  readToolSourceType,
  registryCapabilityChips,
  registryDetailToListItem,
  registryItemKey,
  registryItemIcon,
  registryListMeta,
  registryListTitle,
  registryTemplateForCategory,
  summaryLine,
  toolListMeta,
  toolListOwnerLabel,
  toolSearchHaystack,
  toolSourceLabel,
} from "@/features/registries/lib/registryConsole";
import type { AdminRegistryListItem, AdminToolSummary } from "@/shared/data";
import { I18nProvider, type Locale } from "@/shared/i18n";

jest.mock("antd", () => {
  const React = require("react");
  const Input = ({ prefix, suffix, status: _status, ...props }: any) =>
    React.createElement(
      "div",
      { className: "mock-input" },
      prefix,
      React.createElement("input", props),
      suffix,
    );
  Input.TextArea = (props: any) => React.createElement("textarea", props);
  // 命名框用的是 <Modal> 组件，重名警告刻意不再叠一个 Modal.confirm。
  const Modal = ({ open, title, children, footer }: any) =>
    open
      ? React.createElement(
          "div",
          { className: "mock-modal" },
          title,
          children,
          footer,
        )
      : null;
  Modal.confirm = jest.fn();
  return {
    Drawer: ({ open, children, rootClassName }: any) =>
      open
        ? React.createElement("section", { className: rootClassName }, children)
        : null,
    Dropdown: ({ children }: any) => React.createElement(React.Fragment, null, children),
    Input,
    Modal,
    Spin: ({ children }: any) => React.createElement(React.Fragment, null, children),
    message: {
      info: jest.fn(),
      success: jest.fn(),
      error: jest.fn(),
      warning: jest.fn(),
    },
  };
});

jest.mock("@/shared/data", () => ({
  ApiError: class ApiError extends Error {},
  deleteAdminSource: jest.fn(),
  getAdminRegistries: jest.fn(),
  getAdminSource: jest.fn(),
  updateAdminSource: jest.fn(),
  validateAdminRegistry: jest.fn(),
  getAdminTools: jest.fn().mockResolvedValue({ status: 200, code: 0, msg: "ok", data: [] }),
}));

const translate = (key: string) => key;
const zhToolTranslate = (key: string) => {
  const messages: Record<string, string> = {
    "toolSource.platform": "内置",
    "toolSource.external": "外部",
  };
  return messages[key] ?? key;
};

const registryItems: AdminRegistryListItem[] = [
  {
    category: "providers",
    file: "openai.yml",
    key: "openai",
    name: "OpenAI",
    status: "ready",
    summary: { key: "openai", baseUrl: "https://api.openai.com" },
  },
  {
    category: "models",
    file: "broken-model.yml",
    key: "broken-model",
    name: "Broken Model",
    status: "invalid",
    diagnostic: { severity: "error", code: "unknown_provider", message: "Unknown provider missing" },
    diagnosticCount: 1,
    summary: {
      key: "broken-model",
      provider: "missing",
      protocol: "OPENAI",
      type: "image-generation",
      isVision: true,
      isReasoner: true,
      isFunction: false,
    },
  },
];

function renderRegistryConsole(locale: Locale, mobile = false) {
  return renderToStaticMarkup(
    React.createElement(
      I18nProvider,
      { locale, persistLocale: false },
      React.createElement(RegistryConsole, { mobile }),
    ),
  );
}

describe("RegistryConsole", () => {
  it("uses the standalone management page layout contract", () => {
    const html = renderRegistryConsole("en-US");

    expect(html).toContain("management-page-console");
    expect(html).toContain("minmax(0,1fr)");
    expect(html).toContain("registry-category-tabs-actions");
    expect(html).toContain("is-icon-only");
    expect(html).not.toContain("command-modal-section");
  });

  it("moves the registry list into a left drawer on mobile", () => {
    const html = renderRegistryConsole("zh-CN", true);

    expect(html).toContain("registry-mobile-list-drawer");
    expect(html).toContain("registry-console-list-pane");
    expect(html).toContain("registry-console-detail-region");
    expect(html).not.toContain("registry-console-resize-handle");
  });

  it("renders provider/model/tool management in Chinese", () => {
    const html = renderRegistryConsole("zh-CN");

    expect(html).toContain("搜索 registry 配置");
    expect(html).toContain("供应商");
    expect(html).toContain("模型");
    expect(html).not.toContain("视口服务器");
    expect(html).toContain("工具");
    expect(html).not.toContain("MCP 服务器");
    expect(html).not.toContain("MCP 连接器");
    expect(html).toContain("全部状态");
    expect(html).toContain("请选择或新建 registry 配置");
  });

  it("renders provider/model/tool management in English", () => {
    const html = renderRegistryConsole("en-US");

    expect(html).toContain("Search registry configs");
    expect(html).toContain("Providers");
    expect(html).toContain("Models");
    expect(html).not.toContain("Viewport Servers");
    expect(html).toContain("Tools");
    expect(html).not.toContain("MCP Servers");
  });

  it("filters registry items by category, status, summary, and diagnostic", () => {
    expect(filterRegistryItems(registryItems, {}).map(item => item.category)).toEqual(["providers", "models"]);
    expect(registryItemKey(registryItems[0])).toBe("providers/openai.yml");
    expect(summaryLine({ key: "openai", protocols: ["OPENAI", "ANTHROPIC"] })).toBe(
      "key: openai · protocols: OPENAI, ANTHROPIC",
    );
    expect(
      filterRegistryItems(registryItems, { categoryFilter: "models" }).map(registryItemKey),
    ).toEqual(["models/broken-model.yml"]);
    expect(
      filterRegistryItems(registryItems, { searchText: "unknown provider" }).map(registryItemKey),
    ).toEqual(["models/broken-model.yml"]);
    expect(
      filterRegistryItems(registryItems, { searchText: "api.openai" }).map(registryItemKey),
    ).toEqual(["providers/openai.yml"]);
  });

  it("creates collision-free category templates", () => {
    expect(defaultRegistryFileName("providers", registryItems)).toBe(
      "new-provider.yml",
    );
    expect(
      defaultRegistryFileName("models", [
        ...registryItems,
        {
          category: "models",
          file: "new-model.yml",
          status: "ready",
        },
      ]),
    ).toBe("new-model-2.yml");
    expect(
      registryTemplateForCategory("models", "new-model.yml"),
    ).toContain("provider:");
    for (const category of ["models", "providers"] as const) {
      expect(registryTemplateForCategory(category, "new.yml")).toContain("icon: default");
    }
  });

  it.each(["models", "providers"] as const)("uses only the explicit icon for %s", (category) => {
    const item: AdminRegistryListItem = {
      category,
      file: "deepseek.yml",
      key: "deepseek",
      name: "DeepSeek",
      status: "ready",
    };
    expect(registryItemIcon(item)?.family).toBe("default");
    expect(registryItemIcon({ ...item, summary: { icon: "unknown" } })?.family).toBe("default");
    expect(registryItemIcon({ ...item, summary: { icon: "default" } })?.family).toBe("default");
    expect(registryItemIcon({ ...item, summary: { icon: "qwen" } })?.family).toBe("qwen");
  });

  it("formats registry list metadata and model capability chips", () => {
    expect(registryListTitle(registryItems[0])).toBe("openai");
    expect(registryListMeta(registryItems[0], translate)).toBe("https://api.openai.com");
    expect(registryListTitle(registryItems[1])).toBe("Broken Model");
    expect(registryListMeta(registryItems[1], translate)).toBe("missing · OPENAI · image");
    expect(registryCapabilityChips(registryItems[1]).map((chip) => chip.key)).toEqual([
      "vision",
      "reasoner",
    ]);
  });

  it("renders model capability chips as accessible icon-only tags", () => {
    const chip = registryCapabilityChips(registryItems[1])[0];
    const html = renderToStaticMarkup(
      React.createElement(RegistryCapabilityIconTag, { chip, label: "视觉" }),
    );

    expect(html).toContain('aria-label="视觉"');
    expect(html).toContain('title="视觉"');
    expect(html).toContain('data-material-icon="visibility"');
    expect(html).not.toContain(">视觉<");
  });

  it("maps registry detail responses back to slim list items", () => {
    expect(
      registryDetailToListItem({
        category: "models",
        file: "broken-model.yml",
        key: "broken-model",
        name: "Broken Model",
        status: "invalid",
        diagnostics: [
          { severity: "error", code: "unknown_provider", message: "Unknown provider missing" },
        ],
        summary: { provider: "missing" },
        updatedAt: 1710000000000,
      }),
    ).toMatchObject({
      category: "models",
      file: "broken-model.yml",
      diagnosticCount: 1,
      summary: { provider: "missing" },
    });
  });

  it("normalizes current flat non-MCP tool fields", () => {
    const tool: AdminToolSummary = {
      key: "builtin_datetime",
      name: "Datetime",
      description: "Current time",
      sourceCategory: "platform",
      sourceType: "local",
      kind: "backend",
    };

    expect(readToolSourceCategory(tool)).toBe("platform");
    expect(readToolSourceType(tool)).toBe("local");
    expect(readToolKind(tool)).toBe("backend");
    expect(toolSourceLabel("external", zhToolTranslate)).toBe("外部");
    expect(normalizeToolToSummary(tool).summary).toMatchObject({
      sourceCategory: "platform",
      sourceType: "local",
      kind: "backend",
      description: "Current time",
    });
    expect(toolSearchHaystack(tool)).toContain("datetime");
    expect(toolSearchHaystack(tool)).toContain("backend");
  });

  it("formats non-MCP tool owner labels without repeating localized source text", () => {
    const platformTool = normalizeToolToSummary({
      key: "builtin_datetime",
      name: "Datetime",
      sourceCategory: "platform",
      sourceType: "local",
      kind: "backend",
    });
    const extensionTool = normalizeToolToSummary({
      key: "extension_tool",
      name: "Extension Tool",
      sourceCategory: "external",
      sourceType: "agent-local",
      kind: "frontend",
    });

    expect(toolListOwnerLabel(platformTool, zhToolTranslate)).toBe("内置");
    expect(toolListOwnerLabel(extensionTool, zhToolTranslate)).toBe("外部");
    expect(listItemOwnerLabel(platformTool, true, zhToolTranslate)).toBe("内置");
    expect(toolListMeta(platformTool)).toBe("builtin_datetime · local · platform · backend");
    expect(toolListMeta(extensionTool)).toBe("extension_tool · agent-local · external · frontend");
    expect(toolListMeta(platformTool)).not.toContain("内置");
  });

  it("keeps request and dirty-draft behavior in the Registry runtime", () => {
    const source = fs.readFileSync(
      path.join(
        process.cwd(),
        "src/features/registries/hooks/useRegistryConsoleRuntime.ts",
      ),
      "utf8",
    );

    expect(source).toContain("getAdminRegistries");
    expect(source).toContain("getAdminSource");
    expect(source).toContain("validateAdminRegistry");
    expect(source).toContain("updateAdminSource");
    expect(source).toContain("deleteAdminSource");
    expect(source).toContain("setDirty(true)");
    expect(source).toContain("window.confirm");
  });

  it("reads the draft key and normalizes the file name stem", () => {
    expect(readDraftKey("key: th-minimax-m4\nname: Max M4\n")).toBe("th-minimax-m4");
    expect(readDraftKey('key: "quoted key" # tail\n')).toBe("quoted key");
    expect(readDraftKey("key: a#b # tail\n")).toBe("a#b");
    expect(readDraftKey("name: x\n  key: indented\n")).toBe("");
    expect(readDraftKey("key:\nname: x\n")).toBe("");
    expect(readDraftKey("key: |\n  block\n")).toBe("");
    expect(readDraftKey("key: [a, b]\n")).toBe("");

    expect(normalizeRegistryFileStem("  foo  ")).toEqual({ ok: true, stem: "foo" });
    expect(normalizeRegistryFileStem("foo.yml")).toEqual({ ok: true, stem: "foo" });
    expect(normalizeRegistryFileStem("foo.YAML")).toEqual({ ok: true, stem: "foo" });
    expect(normalizeRegistryFileStem("  ")).toEqual({ ok: false, reason: "empty" });
    expect(normalizeRegistryFileStem(".yml")).toEqual({ ok: false, reason: "empty" });
    for (const invalid of [".hidden", "a/b", "a\\b", "a..b", "a:b", 'a"b', "a|b", "a?"]) {
      expect(normalizeRegistryFileStem(invalid)).toEqual({ ok: false, reason: "invalid" });
    }

    expect(registryFileStem("openai.yaml")).toBe("openai");
    expect(defaultRegistryFileStem("key: from-draft\n")).toBe("from-draft");
    expect(defaultRegistryFileStem("name: x\n", "detail-key", "new-model.yml")).toBe("detail-key");
    expect(defaultRegistryFileStem("name: x\n", undefined, "new-model.yml")).toBe("new-model");
    expect(defaultRegistryFileStem("key: a/b\n", "detail-key", "new-model.yml")).toBe("detail-key");
    expect(defaultRegistryFileStem("name: x\n", undefined, undefined)).toBe("");
  });

  it("detects existing files by stem and keeps their extension on overwrite", () => {
    const items = [
      ...registryItems,
      { category: "models" as const, file: "DeepSeek.yaml", status: "ready" as const },
    ];

    expect(findRegistryFileConflict(items, "models", "broken-model")).toBe("broken-model.yml");
    expect(findRegistryFileConflict(items, "models", "deepseek")).toBe("DeepSeek.yaml");
    expect(findRegistryFileConflict(items, "providers", "broken-model")).toBe("");
    expect(findRegistryFileConflict(items, "models", "  ")).toBe("");

    expect(resolveRegistryFileName("foo")).toBe(`foo${REGISTRY_FILE_EXTENSION}`);
    expect(resolveRegistryFileName("foo", "bar.yaml")).toBe("foo.yaml");
    expect(resolveRegistryFileName("foo", "bar")).toBe(`foo${REGISTRY_FILE_EXTENSION}`);
  });

  it("ships the new-file name dialog copy in both locales", () => {
    for (const locale of ["zh-CN", "en-US"]) {
      const source = fs.readFileSync(
        path.join(process.cwd(), `src/shared/i18n/locales/${locale}.ts`),
        "utf8",
      );
      for (const key of [
        "title",
        "label",
        "hint",
        "error.empty",
        "error.invalid",
        "conflict",
        "overwrite",
        "cancel",
      ]) {
        expect(source).toContain(`"registryConsole.nameDialog.${key}"`);
      }
    }
  });

  it("names new registry files through the console instead of saving directly", () => {
    const runtime = fs.readFileSync(
      path.join(
        process.cwd(),
        "src/features/registries/hooks/useRegistryConsoleRuntime.ts",
      ),
      "utf8",
    );
    const console = fs.readFileSync(
      path.join(
        process.cwd(),
        "src/features/registries/components/RegistryConsole.tsx",
      ),
      "utf8",
    );

    expect(runtime).toContain("refreshFileNameConflict");
    expect(runtime).toContain("defaultFileNameStem");
    expect(runtime).toContain("findRegistryFileConflict");
    expect(runtime).toContain("baseSha256: newDraft ? undefined : detail.sha256");
    expect(console).toContain("handleSaveRequest");
    expect(console).toContain("REGISTRY_FILE_EXTENSION");
    expect(console).toContain("registryConsole.nameDialog.title");
    expect(console).toContain("registryConsole.nameDialog.overwrite");
    expect(console).toContain("registryConsole.nameDialog.conflict");
    // 重名只内联警告，不叠第二个 Modal。
    expect(console).not.toContain("onClick={() => void runtime.saveDraft()}");
    expect(console).not.toContain("onSave={() => void runtime.saveDraft()}");
  });

  it("wires row actions and delete into the list pane and console", () => {
    const listPane = fs.readFileSync(
      path.join(
        process.cwd(),
        "src/features/registries/components/RegistryListPane.tsx",
      ),
      "utf8",
    );
    const console = fs.readFileSync(
      path.join(
        process.cwd(),
        "src/features/registries/components/RegistryConsole.tsx",
      ),
      "utf8",
    );

    expect(listPane).toContain("RowMoreMenu");
    expect(listPane).toContain("registryConsole.action.delete");
    expect(console).toContain("runtime.deleteItem");
    expect(console).toContain("runtime.validateItem");
    expect(console).toContain("Modal.confirm");
  });
});
