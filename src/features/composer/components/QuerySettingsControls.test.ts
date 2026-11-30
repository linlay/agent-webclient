import { interactionDefaults } from "@/shared/contracts/interaction";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Agent } from "@/features/agents/lib/agentState";
import {
  currentAgentFromModelConfig,
  
  buildPersistedModelConfigOverride,
  clearCoderModelOptionsCacheForTest,
  getCachedCoderModelOptions,
  loadCoderModelOptions,
  normalizeCoderModelOptionsResponse,
  QuerySettingsControls,
  resolveCoderAgentDefaultModelOverride,
  resolveEmbeddedCoderModelOptions,
  resolveModelOptionsSource,
  shouldRetryModelOptionsOnOpen,
  toAgentConfigKey,
} from "@/features/composer/components/QuerySettingsControls";
import { buildModelMenuItems } from "@/features/model-config/components/ModelMenuPresenter";

jest.mock("@/app/state/AppContext", () => ({
  useAppContext: jest.fn(() => ({ state: { agents: [] }, dispatch: jest.fn() })),
}));

jest.mock("@/features/workers/lib/currentWorker", () => ({
  resolveCurrentWorkerSummary: jest.fn(),
}));

jest.mock("@/shared/data", () => ({
  getModelOptions: jest.fn(),
  updateAgentModelConfig: jest.fn(),
}));

jest.mock("@/shared/i18n", () => ({
  useI18n: () => ({
    t: (key: string) => {
      const messages: Record<string, string> = {
        "composer.query.access.ask_for_approval": "请求批准",
        "composer.query.access.title": "设置本次运行权限",
        "composer.query.model.default": "默认模型",
        "composer.query.model.empty": "暂无可选模型",
        "composer.query.model.group": "模型",
        "composer.query.model.loadFailed": "模型加载失败，重新打开可重试",
        "composer.query.model.loading": "正在加载模型...",
        "composer.query.model.refresh": "刷新模型列表",
        "composer.query.model.refreshFailed": "刷新模型列表失败",
        "composer.query.model.saving": "保存中...",
        "composer.query.model.title": "选择模型和思考深度",
        "composer.query.reasoning.group": "思考深度",
        "composer.query.reasoning.HIGH": "高",
        "composer.query.reasoning.MEDIUM": "中",
        "composer.query.reasoning.NONE": "关闭",
        "composer.query.reasoning.default": "默认思考",
        "composer.query.reasoning.empty": "暂无可选思考深度",
      };
      return messages[key] || key;
    },
  }),
}));

const { resolveCurrentWorkerSummary } = jest.requireMock(
  "@/features/workers/lib/currentWorker",
) as {
  resolveCurrentWorkerSummary: jest.Mock;
};
const { getModelOptions, updateAgentModelConfig } = jest.requireMock(
  "@/shared/data",
) as {
  getModelOptions: jest.Mock;
  updateAgentModelConfig: jest.Mock;
};

type TestMenuItem = {
  key: string;
  type?: string;
  children?: TestMenuItem[];
  label?: React.ReactNode;
  extra?: React.ReactNode;
  popupClassName?: string;
};

function getSettingsItem(
  items: TestMenuItem[],
  key: string,
): TestMenuItem | undefined {
  return getModelMenuChildren(items).find(
    (item) => item.key === key && Array.isArray(item.children),
  );
}

function getModelItems(items: TestMenuItem[]): TestMenuItem[] {
  return getModelMenuChildren(items).filter((item) =>
    String(item.key).startsWith("model:") || String(item.key).startsWith("model-status:"),
  );
}

function getModelGroup(items: TestMenuItem[]): TestMenuItem | undefined {
  return items.find((item) => item.key === "models");
}

function getModelMenuChildren(items: TestMenuItem[]): TestMenuItem[] {
  return getModelGroup(items)?.children || [];
}

function getModelGroupLabel(items: TestMenuItem[]): React.ReactNode {
  return getModelGroup(items)?.label;
}

function modelMenuT(key: string): string {
  const messages: Record<string, string> = {
    "composer.query.model.empty": "暂无可选模型",
    "composer.query.model.group": "模型",
    "composer.query.model.loadFailed": "模型加载失败，重新打开可重试",
    "composer.query.model.loading": "正在加载模型...",
    "composer.query.model.refresh": "刷新模型列表",
    "composer.query.reasoning.group": "思考深度",
    "composer.query.serviceTier.group": "速度模式",
  };
  return messages[key] || key;
}

function buildTestModelMenu({
  modelListAction,
}: {
  modelListAction?: {
    label: string;
    busy?: boolean;
    disabled?: boolean;
    onTrigger: () => void;
  };
} = {}): TestMenuItem[] {
  return buildModelMenuItems({
    models: [
      {
        key: "babelark-qwen3_5-plus",
        name: "Qwen Coder Plus",
        icon: "Qwen Coder Plus",
        provider: "babelark",
        modelId: "qwen3.5-plus",
        protocol: "OPENAI",
        isReasoner: true,
        isVision: true,
      },
    ],
    reasoningEfforts: [{ key: "HIGH", label: "HIGH" }],
    modelOverride: { key: "babelark-qwen3_5-plus", reasoningEffort: "HIGH" },
    selectedModelKey: "babelark-qwen3_5-plus",
    selectedReasoningEffort: "HIGH",
    modelListAction,
    t: modelMenuT,
  }) as TestMenuItem[];
}

function renderNode(node: React.ReactNode): string {
  return renderToStaticMarkup(React.createElement(React.Fragment, null, node));
}

describe("QuerySettingsControls", () => {
  beforeEach(() => {
    clearCoderModelOptionsCacheForTest();
    getModelOptions.mockReset();
    updateAgentModelConfig.mockReset();
    resolveCurrentWorkerSummary.mockReturnValue({
      type: "agent",
      raw: { mode: "REACT" },
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("shows the access selector for every agent", () => {
    const html = renderToStaticMarkup(
      React.createElement(QuerySettingsControls, {
        accessLevel: "ask_for_approval",
        modelOverride: {},
        onAccessLevelChange: jest.fn(),
        onModelOverrideChange: jest.fn(),
      }),
    );

    expect(html).toContain("请求批准");
  });

  it("builds complete persisted model config payloads from partial menu changes", () => {
    expect(
      buildPersistedModelConfigOverride({
        current: { key: "old-model", reasoningEffort: "LOW" },
        patch: { key: "new-model" },
        defaults: { defaultModelKey: "default-model", defaultReasoningEffort: "HIGH" },
      }),
    ).toEqual({ key: "new-model", reasoningEffort: "LOW" });

    expect(
      buildPersistedModelConfigOverride({
        current: {},
        patch: { reasoningEffort: "NONE" },
        defaults: { defaultModelKey: "default-model", defaultReasoningEffort: "HIGH" },
      }),
    ).toEqual({ key: "default-model", reasoningEffort: "NONE" });
  });

  it("normalizes worker agent keys before model config persistence", () => {
    expect(toAgentConfigKey("agent:coder")).toBe("coder");
    expect(toAgentConfigKey("coder")).toBe("coder");
    expect(toAgentConfigKey(" agent:coder ")).toBe("coder");
  });

  it("shows the model selector only when the Platform enables it", () => {
    resolveCurrentWorkerSummary.mockReturnValue({
      type: "agent",
      raw: { mode: "KBASE" },
    });
    const render = (model: boolean | undefined) => renderToStaticMarkup(
      React.createElement(QuerySettingsControls, {
        accessLevel: "ask_for_approval",
        modelOverride: {},
        onAccessLevelChange: jest.fn(),
        onModelOverrideChange: jest.fn(),
        ...(model === undefined ? {} : { interactionConfig: { ...interactionDefaults("CODER"), model } }),
      }),
    );
    expect(render(true)).toContain("正在加载模型");
    expect(render(false)).not.toContain("正在加载模型");
    // The mode is never a fallback: without a resolved config it stays hidden.
    resolveCurrentWorkerSummary.mockReturnValue({ type: "agent", raw: { mode: "CODER" } });
    expect(render(undefined)).not.toContain("正在加载模型");
  });

  it("shows a lightning icon for FAST service tier in the model button", () => {
    resolveCurrentWorkerSummary.mockReturnValue({
      type: "agent",
      raw: { mode: "CODER" },
    });

    const html = renderToStaticMarkup(
      React.createElement(QuerySettingsControls, {
        interactionConfig: interactionDefaults("CODER"),
        accessLevel: "ask_for_approval",
        modelOverride: {
          key: "gpt-5.4",
          reasoningEffort: "MEDIUM",
          serviceTier: "FAST",
        },
        onAccessLevelChange: jest.fn(),
        onModelOverrideChange: jest.fn(),
      }),
    );

    expect(html).toContain("bolt");
    expect(html).toContain("gpt-5.4");
    expect(html).toContain("中");
    expect(html).not.toContain("快速");
  });

  it("can hide the model selector while keeping access controls", () => {
    resolveCurrentWorkerSummary.mockReturnValue({
      type: "agent",
      raw: { mode: "CODER" },
    });

    const html = renderToStaticMarkup(
      React.createElement(QuerySettingsControls, {
        accessLevel: "ask_for_approval",
        modelOverride: {},
        onAccessLevelChange: jest.fn(),
        onModelOverrideChange: jest.fn(),
        showModelSelector: false,
      }),
    );

    expect(html).toContain("请求批准");
    expect(html).not.toContain("正在加载模型");
  });

  it("keeps access enabled when controls are disabled", () => {
    resolveCurrentWorkerSummary.mockReturnValue({
      type: "agent",
      raw: { mode: "CODER" },
    });

    const html = renderToStaticMarkup(
      React.createElement(QuerySettingsControls, {
        interactionConfig: interactionDefaults("CODER"),
        accessLevel: "ask_for_approval",
        disabled: true,
        modelOverride: {},
        onAccessLevelChange: jest.fn(),
        onModelOverrideChange: jest.fn(),
      }),
    );

    expect(html).toContain("请求批准");
    expect(html).toContain("正在加载模型");
    expect(html).toContain("disabled=\"\"");
    expect(html).not.toContain(
      "query-settings-btn ui-btn ui-btn-ghost ui-btn-sm\" disabled",
    );
  });

  it("loads global CODER model options", async () => {
    getModelOptions.mockResolvedValue({
      data: {
        models: [{ key: "coder-model", name: "Qwen Coder", modelId: "qwen3-coder" }],
        reasoningEfforts: [{ key: "NONE", label: "NONE" }],


      },
    });

    await expect(loadCoderModelOptions()).resolves.toMatchObject({
      models: [{ key: "coder-model", name: "Qwen Coder", modelId: "qwen3-coder" }],
      reasoningEfforts: [{ key: "NONE", label: "NONE" }],


    });
    expect(getModelOptions).toHaveBeenCalledWith(undefined, { force: false });
  });

  it("loads and caches CODER model options by agent key", async () => {
    getModelOptions.mockResolvedValueOnce({
      data: {
        models: [{ key: "claude-sonnet-4-6", name: "MiniMax-M2.7", modelId: "claude-sonnet-4-6" }],
        reasoningEfforts: [{ key: "LOW", label: "LOW" }],
      },
    });
    getModelOptions.mockResolvedValueOnce({
      data: {
        models: [{ key: "codex-model", name: "Codex Model", modelId: "gpt-5.5" }],
        reasoningEfforts: [{ key: "MEDIUM", label: "MEDIUM" }],
      },
    });

    await expect(loadCoderModelOptions("claudeCoder")).resolves.toMatchObject({
      models: [{ key: "claude-sonnet-4-6", name: "MiniMax-M2.7" }],
    });
    await expect(loadCoderModelOptions("claudeCoder")).resolves.toMatchObject({
      models: [{ key: "claude-sonnet-4-6", name: "MiniMax-M2.7" }],
    });
    await expect(loadCoderModelOptions("codexCoder")).resolves.toMatchObject({
      models: [{ key: "codex-model", name: "Codex Model" }],
    });

    expect(getModelOptions).toHaveBeenNthCalledWith(1, "claudeCoder", { force: false });
    expect(getModelOptions).toHaveBeenNthCalledWith(2, "codexCoder", { force: false });
    expect(getModelOptions).toHaveBeenCalledTimes(2);
  });

  it("returns cached model options after the first successful load", async () => {
    getModelOptions.mockResolvedValue({
      data: {
        models: [{ key: "cached-model", name: "Cached Coder", modelId: "qwen3-cached" }],
        reasoningEfforts: [{ key: "MEDIUM", label: "MEDIUM" }],
      },
    });

    await expect(loadCoderModelOptions()).resolves.toMatchObject({
      models: [{ key: "cached-model", name: "Cached Coder" }],
      reasoningEfforts: [{ key: "MEDIUM" }],
    });
    await expect(loadCoderModelOptions()).resolves.toMatchObject({
      models: [{ key: "cached-model", name: "Cached Coder" }],
      reasoningEfforts: [{ key: "MEDIUM" }],
    });

    expect(getModelOptions).toHaveBeenCalledTimes(1);
    expect(getCachedCoderModelOptions()).toMatchObject({
      models: [{ key: "cached-model", name: "Cached Coder" }],
      reasoningEfforts: [{ key: "MEDIUM" }],
    });
  });

  it("coalesces concurrent model option loads into one request", async () => {
    getModelOptions.mockResolvedValue({
      data: {
        models: [{ key: "shared-model", name: "Shared Coder", modelId: "qwen3-shared" }],
        reasoningEfforts: [{ key: "LOW", label: "LOW" }],
      },
    });

    const first = loadCoderModelOptions();
    const second = loadCoderModelOptions();

    expect(getModelOptions).toHaveBeenCalledTimes(1);
    await expect(Promise.all([first, second])).resolves.toMatchObject([
      {
        models: [{ key: "shared-model", name: "Shared Coder", modelId: "qwen3-shared" }],
        reasoningEfforts: [{ key: "LOW", label: "LOW" }],
      },
      {
        models: [{ key: "shared-model", name: "Shared Coder", modelId: "qwen3-shared" }],
        reasoningEfforts: [{ key: "LOW", label: "LOW" }],
      },
    ]);
  });

  it("does not cache failed model option loads", async () => {
    getModelOptions
      .mockRejectedValueOnce(new Error("network timeout"))
      .mockResolvedValueOnce({
        data: {
          models: [{ key: "retry-model", name: "Retry Coder", modelId: "qwen3-retry" }],
          reasoningEfforts: [{ key: "HIGH", label: "HIGH" }],
        },
      });

    await expect(loadCoderModelOptions()).rejects.toThrow("network timeout");
    expect(getCachedCoderModelOptions()).toBeNull();

    await expect(loadCoderModelOptions()).resolves.toMatchObject({
      models: [{ key: "retry-model", name: "Retry Coder" }],
      reasoningEfforts: [{ key: "HIGH" }],
    });
    expect(getModelOptions).toHaveBeenCalledTimes(2);
  });

  it("normalizes standard, nested, and bare model option payloads", () => {
    const payload = {
      models: [
        {
          key: "coder-model",
          name: "Qwen Coder",
          icon: "Qwen Coder",
          modelId: "qwen3-coder",
          isReasoner: true,
          isVision: false,
        },
        { key: "", modelId: "ignored", isReasoner: true, isVision: false },
      ],
      reasoningEfforts: [
        { key: "NONE", label: "NONE" },
        { key: "", label: "ignored" },
      ],
      serviceTiers: [
        { key: "FLEX", label: "Flex" },
        { key: "", label: "ignored" },
      ],


    };

    expect(normalizeCoderModelOptionsResponse({ data: payload })).toMatchObject({
      models: [{ key: "coder-model", name: "Qwen Coder", icon: "Qwen Coder" }],
      reasoningEfforts: [{ key: "NONE" }],
      serviceTiers: [{ key: "STANDARD" }, { key: "FLEX" }],


      recognized: true,
    });
    expect(normalizeCoderModelOptionsResponse({ data: { data: payload } })).toMatchObject({
      models: [{ key: "coder-model", name: "Qwen Coder", icon: "Qwen Coder" }],
      reasoningEfforts: [{ key: "NONE" }],
      serviceTiers: [{ key: "STANDARD" }, { key: "FLEX" }],


      recognized: true,
    });
    expect(normalizeCoderModelOptionsResponse(payload)).toMatchObject({
      models: [{ key: "coder-model", name: "Qwen Coder", icon: "Qwen Coder" }],
      reasoningEfforts: [{ key: "NONE" }],
      serviceTiers: [{ key: "STANDARD" }, { key: "FLEX" }],


      recognized: true,
    });
  });

  it("uses embedded agent model options when they are present", () => {
    const embedded = resolveEmbeddedCoderModelOptions({
      mode: "CODER",
      modelOptions: {
        models: [
          {
            key: "acp-model",
            name: "ACP Model",
            icon: "ChatGPT",
            modelId: "unrecognized-model",
          },
        ],
        reasoningEfforts: [{ key: "HIGH", label: "HIGH" }],
        serviceTiers: [{ key: "FAST", label: "Fast" }],



      },
    });

    expect(embedded).toMatchObject({
      models: [{ key: "acp-model", name: "ACP Model", icon: "ChatGPT" }],
      reasoningEfforts: [{ key: "HIGH" }],
      serviceTiers: [{ key: "STANDARD" }, { key: "FAST" }],



    });
    expect(getModelOptions).not.toHaveBeenCalled();
  });

  it("treats empty embedded agent model options as present", () => {
    const embedded = resolveEmbeddedCoderModelOptions({
      mode: "CODER",
      modelOptions: {
        models: [],
        reasoningEfforts: [],
      },
    });

    expect(embedded).toEqual({
      models: [],
      reasoningEfforts: [],
      serviceTiers: [{ key: "STANDARD", label: "Standard" }],



    });
    expect(getModelOptions).not.toHaveBeenCalled();
  });

  it("returns null when embedded agent model options are absent", () => {
    expect(resolveEmbeddedCoderModelOptions({ mode: "CODER" })).toBeNull();
  });

  it("renders ACP-provided service tiers instead of filtering them to a fixed list", () => {
    const items = buildModelMenuItems({
      models: [
        {
          key: "gpt-5.3",
          name: "GPT-5.3",
          modelId: "gpt-5.3",
          isReasoner: true,
          isVision: false,
          serviceTiers: ["FLEX"],
        },
      ],
      reasoningEfforts: [{ key: "MEDIUM", label: "MEDIUM" }],
      serviceTiers: [
        { key: "STANDARD", label: "Standard" },
        { key: "FLEX", label: "Flex" },
      ],
      modelOverride: { key: "gpt-5.3", reasoningEffort: "MEDIUM", serviceTier: "FLEX" },
      selectedModelKey: "gpt-5.3",
      selectedReasoningEffort: "MEDIUM",
      selectedServiceTier: "FLEX",
      t: (key) => {
        const messages: Record<string, string> = {
          "composer.query.reasoning.group": "思考深度",
          "composer.query.reasoning.MEDIUM": "中",
          "composer.query.serviceTier.group": "速度模式",
          "composer.query.serviceTier.STANDARD": "标准",
          "composer.query.serviceTier.FLEX": "灵活",
          "composer.query.model.group": "模型",
        };
        return messages[key] || key;
      },
    }) as TestMenuItem[];

    const serviceTierGroup = getSettingsItem(items, "service-tier");
    expect(serviceTierGroup?.children?.map((item) => item.key)).toEqual([
      "serviceTier:STANDARD",
      "serviceTier:FLEX",
    ]);
  });

  it("renders compact native model options and preserves Chinese reasoning labels", () => {
    const model = {
      key: "native-qwen",
      name: "Qwen",
      icon: "qwen",
      provider: "bailian",
    };
    const options = normalizeCoderModelOptionsResponse({ data: {
      models: [model],
      reasoningEfforts: [{ key: "HIGH", label: "高" }],
    }});
    expect(options.models).toEqual([model]);
    expect(options.reasoningEfforts).toEqual([{ key: "HIGH", label: "高" }]);
    const items = buildModelMenuItems({
      ...options,
      modelOverride: { key: model.key, reasoningEffort: "HIGH" },
      t: (key) => key,
    }) as TestMenuItem[];
    const reasoningGroup = getSettingsItem(items, "reasoning");
    expect(reasoningGroup?.children?.[0]?.label).toMatchObject({
      props: { children: "高" },
    });
  });

  it("restores selection from agent detail and ignores legacy defaults", () => {
    expect(resolveCoderAgentDefaultModelOverride({raw: {
      modelKey: "saved-model", reasoningEffort: "HIGH",
      defaultModelKey: "old-model", defaultReasoningEffort: "MEDIUM", modelConfig: {serviceTier: "FAST"},
    }})).toEqual({key: "saved-model", reasoningEffort: "HIGH"});
  });

  it("does not invent selection when detail has none", () => {
    expect(resolveCoderAgentDefaultModelOverride({raw: {mode: "CODER"}})).toEqual({});
  });

  it("ignores selection fields in model options", () => {
    expect(normalizeCoderModelOptionsResponse({models: [], reasoningEfforts: [],
      defaultModelKey: "stale", defaultReasoningEffort: "MEDIUM", defaultServiceTier: "FAST",
      selectedModelKey: "also-stale", selectedReasoningEffort: "LOW",
    })).toEqual({models: [], reasoningEfforts: [], serviceTiers: [{key: "STANDARD", label: "Standard"}], recognized: true});
  });

  it("loads nested model options returned by a wrapped response", async () => {
    getModelOptions.mockResolvedValue({
      data: {
        data: {
          models: [{ key: "nested-model", name: "Nested Model", modelId: "qwen3-nested" }],
          reasoningEfforts: [{ key: "HIGH", label: "HIGH" }],
        },
      },
    });

    await expect(loadCoderModelOptions()).resolves.toMatchObject({
      models: [{ key: "nested-model", name: "Nested Model", modelId: "qwen3-nested" }],
      reasoningEfforts: [{ key: "HIGH", label: "HIGH" }],
    });
  });

  it("renders selected NONE reasoning label", () => {
    resolveCurrentWorkerSummary.mockReturnValue({
      key: "coder-agent",
      sourceId: "coder-agent",
      type: "agent",
      raw: { mode: "CODER" },
      row: { agentType: "coder" },
    });

    const html = renderToStaticMarkup(
      React.createElement(QuerySettingsControls, {
        interactionConfig: interactionDefaults("CODER"),
        accessLevel: "ask_for_approval",
        modelOverride: { key: "coder-model", reasoningEffort: "NONE" },
        onAccessLevelChange: jest.fn(),
        onModelOverrideChange: jest.fn(),
      }),
    );

    expect(html).toContain("coder-model");
    expect(html).toContain("关闭");
  });

  it("does not display an unsynced default model as the selected model", () => {
    const items = buildModelMenuItems({
      models: [
        {
          key: "deepseek-v4-pro",
          name: "DeepSeek V4 Pro",
          provider: "deepseek",
          modelId: "deepseek-v4-pro",
          isReasoner: true,
          isVision: true,
        },
      ],
      reasoningEfforts: [{ key: "MEDIUM", label: "MEDIUM" }],
      modelOverride: {},
      selectedModelKey: "",
      t: (key) => {
        const messages: Record<string, string> = {
          "composer.query.model.group": "模型",
          "composer.query.reasoning.group": "思考深度",
          "composer.query.serviceTier.group": "速度模式",
        };
        return messages[key] || key;
      },
    }) as TestMenuItem[];

    const [modelItem] = getModelItems(items);
    const settingsHtml = renderNode(
      React.createElement(
        React.Fragment,
        null,
        getSettingsItem(items, "reasoning")?.label,
        getSettingsItem(items, "service-tier")?.label,
      ),
    );

    // 未同步的默认模型不会在档位入口里冒充当前模型，也不会被勾选。
    expect(settingsHtml).not.toContain("DeepSeek V4 Pro");
    expect(modelItem?.extra).toBeNull();
    expect(renderNode(modelItem?.label)).toContain("DeepSeek V4 Pro");
  });

  it("keeps the model list at the top level with the settings rows right under the header", () => {
    const items = buildModelMenuItems({
      models: [
        {
          key: "babelark-qwen3_5-plus",
          name: "Qwen Coder Plus",
          icon: "Qwen Coder Plus",
          provider: "babelark",
          modelId: "qwen3.5-plus",
          protocol: "OPENAI",
          isReasoner: true,
          isVision: true,
        },
        {
          key: "gpt-5.4",
          name: "GPT-5.4",
          provider: "openai",
          isReasoner: true,
          isVision: true,
        },
      ],
      reasoningEfforts: [{ key: "HIGH", label: "HIGH" }],
      modelOverride: {
        key: "babelark-qwen3_5-plus",
        reasoningEffort: "HIGH",
      },
      selectedModelKey: "babelark-qwen3_5-plus",
      selectedReasoningEffort: "HIGH",
      t: (key) => {
        const messages: Record<string, string> = {
          "composer.query.model.empty": "暂无可选模型",
          "composer.query.model.group": "模型",
          "composer.query.model.loadFailed": "模型加载失败，重新打开可重试",
          "composer.query.model.loading": "正在加载模型...",
          "composer.query.reasoning.group": "思考深度",
          "composer.query.reasoning.HIGH": "高",
          "composer.query.reasoning.empty": "暂无可选思考深度",
          "composer.query.serviceTier.group": "速度模式",
          "composer.query.serviceTier.STANDARD": "标准",
        };
        return messages[key] || key;
      },
    }) as TestMenuItem[];

    const children = getModelMenuChildren(items);
    const modelChildren = getModelItems(items);
    const currentRow = modelChildren.find((item) => item.key === "model:babelark-qwen3_5-plus");
    const otherRow = modelChildren.find((item) => item.key === "model:gpt-5.4");
    const reasoningRowHtml = renderNode(getSettingsItem(items, "reasoning")?.label);
    const serviceTierRowHtml = renderNode(getSettingsItem(items, "service-tier")?.label);

    // 一级只有模型列表分组；档位入口排在分组表头下、模型列表前面。
    expect(items.map((item) => item.key)).toEqual(["models"]);
    expect(children.map((item) => item.key)).toEqual([
      "reasoning",
      "service-tier",
      "model-settings-divider",
      "model:babelark-qwen3_5-plus",
      "model:gpt-5.4",
    ]);
    // 两个入口都是 hover 展开的子菜单，行内展示 label + 当前值。
    expect(getSettingsItem(items, "reasoning")?.popupClassName).toContain("query-settings-submenu");
    expect(getSettingsItem(items, "reasoning")?.children?.map((item) => item.key)).toEqual([
      "reasoning:HIGH",
    ]);
    expect(getSettingsItem(items, "service-tier")?.children?.map((item) => item.key)).toEqual([
      "serviceTier:STANDARD",
    ]);
    expect(reasoningRowHtml).toContain("query-model-settings-item");
    expect(reasoningRowHtml).toContain("思考深度");
    expect(reasoningRowHtml).toContain("高");
    expect(serviceTierRowHtml).toContain("速度模式");
    expect(serviceTierRowHtml).toContain("标准");
    // 模型列表项保留当前模型的勾选，未选中的模型没有。
    expect(currentRow?.extra).toBeTruthy();
    expect(otherRow?.extra).toBeNull();
    expect(modelChildren.map((item) => item.key)).toEqual([
      "model:babelark-qwen3_5-plus",
      "model:gpt-5.4",
    ]);
    const modelHtml = renderNode(
      React.createElement(
        React.Fragment,
        null,
        modelChildren.map((item) =>
          React.createElement(React.Fragment, { key: item.key }, item.label),
        ),
      ),
    );
    expect(modelHtml).not.toContain("默认模型");
    expect(modelHtml).toContain("Qwen Coder Plus");
    expect(modelHtml).toContain("query-model-menu-icon");
    expect(modelHtml).toContain("BabelArk");
    expect(modelHtml).not.toContain("babelark-qwen3_5-plus");
    expect(modelHtml).not.toContain("qwen3.5-plus");
  });

  it("reserves room for the submenu arrow next to the settings value", () => {
    const items = buildModelMenuItems({
      models: [],
      reasoningEfforts: [{ key: "HIGH", label: "HIGH" }],
      modelOverride: { key: "th-minimax-m3_1-flash", reasoningEffort: "HIGH" },
      selectedModelKey: "th-minimax-m3_1-flash",
      t: (key) => key,
    }) as TestMenuItem[];
    const settingsHtml = renderNode(getSettingsItem(items, "reasoning")?.label);

    expect(settingsHtml).toContain("query-model-settings-item");
    expect(settingsHtml).toContain("query-model-settings-label");
    expect(settingsHtml).toContain("query-model-settings-value");
    const menuStyles = readFileSync(
      join(__dirname, "../../model-config/components/ModelMenu.module.css"),
      "utf8",
    );
    expect(menuStyles).toMatch(
      /\.query-model-settings-item\s*\{[^}]*display:\s*flex;/,
    );
    expect(menuStyles).toMatch(
      /\.query-model-settings-item\s*\{[^}]*padding-inline-end:\s*20px;/,
    );
  });

  it("renders the fixed six native reasoning effort menu entries", () => {
    const efforts = ["NONE", "LOW", "MEDIUM", "HIGH", "XHIGH", "MAX"] as const;
    const items = buildModelMenuItems({
      models: [],
      reasoningEfforts: efforts.map((key) => ({ key, label: key })),
      modelOverride: { reasoningEffort: "MEDIUM" },
      selectedReasoningEffort: "MEDIUM",
      t: (key) => key,
    }) as TestMenuItem[];

    expect(getSettingsItem(items, "reasoning")?.children?.map((item) => item.key)).toEqual([
      "reasoning:NONE",
      "reasoning:LOW",
      "reasoning:MEDIUM",
      "reasoning:HIGH",
      "reasoning:XHIGH",
      "reasoning:MAX",
    ]);
  });

  it("filters out model options that do not provide a display name", () => {
    const normalized = normalizeCoderModelOptionsResponse({
      data: {
        models: [
          {
            key: "missing-name-coder",
            modelId: "qwen3-missing-name",
            isReasoner: true,
            isVision: false,
          },
          {
            key: "named-coder",
            name: "Named Coder",
            modelId: "qwen3-named",
            isReasoner: true,
            isVision: false,
          },
        ],
        reasoningEfforts: [],
      },
    });
    const items = buildModelMenuItems({
      models: normalized.models,
      reasoningEfforts: [],
      modelOverride: { key: "named-coder" },
      selectedModelKey: "named-coder",
      t: (key) => {
        const messages: Record<string, string> = {
          "composer.query.model.group": "模型",
          "composer.query.reasoning.group": "思考深度",
        };
        return messages[key] || key;
      },
    }) as TestMenuItem[];
    const modelChildren = getModelItems(items);
    const modelHtml = renderToStaticMarkup(
      React.createElement(
        React.Fragment,
        null,
        modelChildren.map((item) =>
          React.createElement(React.Fragment, { key: item.key }, item.label),
        ),
      ),
    );

    expect(normalized.models.map((model) => model.key)).toEqual(["named-coder"]);
    expect(modelChildren.map((item) => item.key)).toEqual([
      "model:named-coder",
    ]);
    expect(modelHtml).toContain("Named Coder");
    expect(modelHtml).not.toContain("missing-name-coder");
    expect(modelHtml).not.toContain("qwen3-missing-name");
  });

  it("retries model loading when the menu opens after an empty or failed load", () => {
    expect(
      shouldRetryModelOptionsOnOpen({
        open: true,
        modelControlsVisible: true,
        agentKey: "agent:coder",
        modelsLoading: false,
        status: "failed",
        models: [],
        reasoningEfforts: [],
      }),
    ).toBe(true);

    expect(
      shouldRetryModelOptionsOnOpen({
        open: true,
        modelControlsVisible: true,
        agentKey: "agent:coder",
        modelsLoading: false,
        status: "loaded",
        models: [
          {
            key: "coder-model",
            provider: "test",
            modelId: "qwen3-coder",
            protocol: "OPENAI",
            isReasoner: true,
            isVision: false,
          },
        ],
        reasoningEfforts: [],
      }),
    ).toBe(false);
  });

  it("does not retry successful empty model responses on every menu open", () => {
    expect(
      shouldRetryModelOptionsOnOpen({
        open: true,
        modelControlsVisible: true,
        agentKey: "agent:coder",
        modelsLoading: false,
        status: "empty",
        models: [],
        reasoningEfforts: [],
      }),
    ).toBe(false);
  });

  it("shows loading, empty, and failed states inside the model list", () => {
    const t = (key: string) => {
      const messages: Record<string, string> = {
        "composer.query.model.empty": "暂无可选模型",
        "composer.query.model.group": "模型",
        "composer.query.model.loadFailed": "模型加载失败，重新打开可重试",
        "composer.query.model.loading": "正在加载模型...",
        "composer.query.reasoning.empty": "暂无可选思考深度",
        "composer.query.reasoning.group": "思考深度",
      };
      return messages[key] || key;
    };
    const emptyItems = buildModelMenuItems({
      models: [],
      reasoningEfforts: [],
      modelOverride: {},
      status: "empty",
      t,
    }) as TestMenuItem[];
    const loadingItems = buildModelMenuItems({
      models: [],
      reasoningEfforts: [],
      modelOverride: {},
      modelsLoading: true,
      t,
    }) as TestMenuItem[];
    const failedItems = buildModelMenuItems({
      models: [],
      reasoningEfforts: [],
      modelOverride: {},
      status: "failed",
      t,
    }) as TestMenuItem[];
    const emptyModelChildren = getModelItems(emptyItems);
    const loadingModelChildren = getModelItems(loadingItems);
    const failedModelChildren = getModelItems(failedItems);

    const emptyHtml = renderToStaticMarkup(
      React.createElement(React.Fragment, null, emptyModelChildren.map((child, index) =>
          React.createElement(React.Fragment, { key: index }, child.label),
      )),
    );
    const loadingHtml = renderToStaticMarkup(
      React.createElement(React.Fragment, null, loadingModelChildren.map((child, index) =>
          React.createElement(React.Fragment, { key: index }, child.label),
      )),
    );
    const failedHtml = renderToStaticMarkup(
      React.createElement(React.Fragment, null, failedModelChildren.map((child, index) =>
          React.createElement(React.Fragment, { key: index }, child.label),
      )),
    );

    expect(emptyModelChildren.map((item) => item.key)).toEqual(["model-status:empty"]);
    expect(loadingModelChildren.map((item) => item.key)).toEqual(["model-status:loading"]);
    expect(failedModelChildren.map((item) => item.key)).toEqual(["model-status:failed"]);
    expect(loadingHtml).toContain("正在加载模型...");
    expect(emptyHtml).toContain("暂无可选模型");
    expect(failedHtml).toContain("模型加载失败，重新打开可重试");
  });

  it("projects flat saved model settings without modifying metadata", () => {
    const existing = {key: "coder", name: "Coder", meta: {workspace: {root: "/workspace"}}};
    const merged = currentAgentFromModelConfig(existing, {agentKey: "coder", modelKey: "new", reasoningEffort: "NONE"});
    expect(merged).toEqual({...existing, modelKey: "new", reasoningEffort: "NONE", serviceTier: undefined});
    expect(currentAgentFromModelConfig(merged, {agentKey: "coder", modelKey: "new", reasoningEffort: "HIGH", serviceTier: "FAST"}).serviceTier).toBe("FAST");
  });

  it("resolves model option sources with manual refresh precedence", () => {
    expect(
      resolveModelOptionsSource({
        forceRefresh: false,
        manualRefreshActive: false,
        hasEmbeddedOptions: true,
        hasCachedOptions: true,
      }),
    ).toBe("embedded");
    expect(
      resolveModelOptionsSource({
        forceRefresh: true,
        manualRefreshActive: true,
        hasEmbeddedOptions: true,
        hasCachedOptions: true,
      }),
    ).toBe("fetch");
    expect(
      resolveModelOptionsSource({
        forceRefresh: false,
        manualRefreshActive: true,
        hasEmbeddedOptions: true,
        hasCachedOptions: true,
      }),
    ).toBe("cache");
    expect(
      resolveModelOptionsSource({
        forceRefresh: false,
        manualRefreshActive: false,
        hasEmbeddedOptions: false,
        hasCachedOptions: false,
      }),
    ).toBe("fetch");
  });

  it("keeps the model list header plain when no refresh action is provided", () => {
    const items = buildTestModelMenu();
    const labelHtml = renderNode(getModelGroupLabel(items));

    expect(labelHtml).toBe("模型");
    expect(labelHtml).not.toContain("query-model-menu-refresh");
    expect(labelHtml).not.toContain("<button");
  });

  it("renders the model list refresh button next to the model group title", () => {
    const onTrigger = jest.fn();
    const items = buildTestModelMenu({
      modelListAction: {
        label: modelMenuT("composer.query.model.refresh"),
        onTrigger,
      },
    });
    const labelHtml = renderNode(getModelGroupLabel(items));

    expect(items.map((item) => item.key)).toEqual(["models"]);
    expect(getModelItems(items).map((item) => item.key)).toEqual([
      "model:babelark-qwen3_5-plus",
    ]);
    expect(labelHtml).toContain("query-model-menu-group-title");
    expect(labelHtml).toContain("模型");
    expect(labelHtml).toContain('type="button"');
    expect(labelHtml).toContain("query-model-menu-refresh");
    expect(labelHtml).toContain('aria-label="刷新模型列表"');
    expect(labelHtml).toContain('title="刷新模型列表"');
    expect(labelHtml).toContain("query-model-menu-refresh-icon");
    expect(labelHtml).not.toContain("is-spinning");
    expect(labelHtml).not.toContain("disabled");
    expect(onTrigger).not.toHaveBeenCalled();
  });

  it("disables and spins the model list refresh button while loading", () => {
    const items = buildTestModelMenu({
      modelListAction: {
        label: modelMenuT("composer.query.model.refresh"),
        busy: true,
        onTrigger: jest.fn(),
      },
    });
    const labelHtml = renderNode(getModelGroupLabel(items));

    expect(labelHtml).toContain('aria-busy="true"');
    expect(labelHtml).toContain("disabled");
    expect(labelHtml).toContain("query-model-menu-refresh-icon is-spinning");
  });

  it("disables the model list refresh button while model config is saving", () => {
    const items = buildTestModelMenu({
      modelListAction: {
        label: modelMenuT("composer.query.model.refresh"),
        disabled: true,
        onTrigger: jest.fn(),
      },
    });
    const labelHtml = renderNode(getModelGroupLabel(items));

    expect(labelHtml).toContain("disabled");
    expect(labelHtml).not.toContain("is-spinning");
  });

  it("reloads model options on demand even when they are cached", async () => {
    getModelOptions
      .mockResolvedValueOnce({
        data: {
          models: [{ key: "cached-model", name: "Cached Coder", modelId: "qwen3-cached" }],
          reasoningEfforts: [{ key: "MEDIUM", label: "MEDIUM" }],
        },
      })
      .mockResolvedValueOnce({
        data: {
          models: [{ key: "fresh-model", name: "Fresh Coder", modelId: "qwen3-fresh" }],
          reasoningEfforts: [{ key: "HIGH", label: "HIGH" }],
        },
      });

    await expect(loadCoderModelOptions("coder")).resolves.toMatchObject({
      models: [{ key: "cached-model", name: "Cached Coder" }],
    });
    await expect(
      loadCoderModelOptions("coder", { force: true }),
    ).resolves.toMatchObject({
      models: [{ key: "fresh-model", name: "Fresh Coder" }],
      reasoningEfforts: [{ key: "HIGH" }],
    });
    await expect(loadCoderModelOptions("coder")).resolves.toMatchObject({
      models: [{ key: "fresh-model", name: "Fresh Coder" }],
    });

    expect(getModelOptions).toHaveBeenCalledTimes(2);
    expect(getCachedCoderModelOptions("coder")).toMatchObject({
      models: [{ key: "fresh-model", name: "Fresh Coder" }],
    });
  });
});

 describe("resolved interaction controls", () => {
  it.each(["REACT", "CODER", "KBASE"])("honors %s detail flags", (mode) => {
    resolveCurrentWorkerSummary.mockReturnValue({type:"agent", sourceId:"agent", raw:{mode}});
    const html = renderToStaticMarkup(React.createElement(QuerySettingsControls, {
      interactionConfig: interactionDefaults(mode), accessLevel:"ask_for_approval", modelOverride:{},
      onAccessLevelChange:jest.fn(), onModelOverrideChange:jest.fn(),
    }));
    if (mode === "KBASE") {
      expect(html).not.toContain("设置本次运行权限");
      expect(html).not.toContain("选择模型和思考深度");
    } else {
      expect(html).toContain("设置本次运行权限");
      expect(html).toContain("选择模型和思考深度");
    }
  });
 });
