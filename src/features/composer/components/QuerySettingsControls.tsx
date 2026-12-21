import { captureModelName, MODEL_FLY_DURATION_MS } from "../lib/modelFly";
import { bindCssModuleClasses } from "@/shared/utils/cssModuleClasses";
import modelPresentation from "@/features/model-config/components/ModelMenu.module.css";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MenuProps } from "antd";
import { Dropdown } from "antd";
import { ComposerTooltip } from "@/features/composer/components/ComposerTooltip";
import { useAppContext } from "@/app/state/AppContext";
import type { Agent } from "@/features/agents/lib/agentState";
import {
  resolveCurrentWorkerSummary,
  type CurrentWorkerSummary,
} from "@/features/workers/lib/currentWorker";
import {
  getModelOptions,
  updateAgentModelConfig,
} from "@/shared/data";
import { normalizeQueryReasoningEffort as normalizeReasoningEffort } from "@/shared/data/api/reasoningEffort";
import { isMobilePath } from "@/shared/utils/mobileRoutes";
import type {
  AgentModelConfigResponse,
  CoderModelOption,
  QueryAccessLevel,
  QueryModelOverride,
  QueryReasoningEffort,
  QueryServiceTier,
  ReasoningEffortOption,
  ServiceTierOption,
} from "@/shared/data";
import { useI18n } from "@/shared/i18n";
import { MaterialIcon } from "@/shared/ui/MaterialIcon";
import type { MaterialIconName } from "@/shared/ui/MaterialIcon";
import { UiButton } from "@/shared/ui/UiButton";
import { useAppMessage } from "@/shared/ui/useAppMessage";
import { buildModelMenuItems } from "@/features/model-config/components/ModelMenuPresenter";
import { ModelOptionsDropdown } from "@/features/model-config/components/ModelOptionsDropdown";
import {
  filterModelOptions,
  filterReasoningOptions,
  filterServiceTierOptions,
  getSelectedModelLabel,
  normalizeModelServiceTier,
  normalizeOptionalModelServiceTier,
  serviceTierSupportedByModel,
} from "@/features/model-config/lib/modelOptions";
import { resolveComposerAccessScope } from "@/features/composer/lib/composerAccessLevel";
const presentationClasses = bindCssModuleClasses({ ...modelPresentation });


interface QuerySettingsControlsProps {
  accessLevel: QueryAccessLevel;
  defaultAccessLevel?: QueryAccessLevel;
  accessDisabled?: boolean;
  accessPending?: boolean;
  compact?: boolean;
  disabled?: boolean;
  modelOverride: QueryModelOverride;
  onAccessLevelChange: (value: QueryAccessLevel) => void;
  onModelOverrideChange: (value: QueryModelOverride) => void;
  showModelSelector?: boolean;
  interactionConfig?: import("@/shared/contracts/interaction").InteractionConfig;
}

type EffectiveAccessLevel = Exclude<QueryAccessLevel, "default">;
const ACCESS_LEVELS: EffectiveAccessLevel[] = [
  "ask_for_approval",
  "auto_approve",
  "full_access",
];

const ACCESS_LEVEL_ICON: Record<EffectiveAccessLevel, MaterialIconName> = {
  ask_for_approval: "front_hand",
  auto_approve: "verified_user",
  full_access: "gpp_maybe",
};
const ACCESS_LEVEL_BUTTON_CLASS: Record<EffectiveAccessLevel, string> = {
  ask_for_approval: "",
  auto_approve:
    "tw:!text-[color-mix(in_srgb,var(--accent-warn)_72%,transparent)]",
  full_access:
    "tw:!text-[color-mix(in_srgb,var(--accent-danger)_72%,transparent)]",
};
const ACCESS_LEVEL_MENU_ITEM_CLASS: Record<EffectiveAccessLevel, string> = {
  ask_for_approval: "query-settings-access-item query-settings-access-item-default tw:text-text-main",
  auto_approve:
    "query-settings-access-item query-settings-access-item-auto_approve tw:text-[color-mix(in_srgb,var(--accent-warn)_72%,transparent)]",
  full_access:
    "query-settings-access-item query-settings-access-item-full_access tw:text-[color-mix(in_srgb,var(--accent-danger)_72%,transparent)]",
};
const ACCESS_LEVEL_MENU_OPTION_CLASS =
  "query-settings-access-menu-option ui-icon-hover-24";
const QUERY_SETTINGS_CONTROLS_CLASS =
  "query-settings-controls tw:inline-flex tw:items-center";
const QUERY_SETTINGS_BUTTON_CLASS =
  "query-settings-btn tw:!min-h-8 tw:!rounded-lg tw:!px-2 tw:!text-[13px] tw:text-text-muted tw:[&_.material-icon]:flex-none tw:[&_.material-icon]:text-sm tw:[&_.ui-btn-label]:inline-flex tw:[&_.ui-btn-label]:min-w-0 tw:[&_.ui-btn-label]:items-center tw:[&_.ui-btn-label]:gap-1 tw:[&_.ui-btn-label>span:not(.material-icon)]:min-w-0 tw:[&_.ui-btn-label>span:not(.material-icon)]:overflow-hidden tw:[&_.ui-btn-label>span:not(.material-icon)]:text-ellipsis tw:[&_.ui-btn-label>span:not(.material-icon)]:whitespace-nowrap";
const QUERY_MODEL_BUTTON_CLASS = "query-model-btn tw:overflow-hidden";
const QUERY_MODEL_SWITCHING_CLASS = "tw:disabled:!opacity-100";
const QUERY_SETTINGS_ICON_BUTTON_CLASS =
  "query-settings-btn tw:!h-8 tw:!min-h-8 tw:!w-8 tw:!min-w-8 tw:flex-none tw:!rounded-lg tw:!p-0 tw:text-text-muted tw:[&_.material-icon]:text-xl";
const QUERY_MODEL_BUTTON_STATE_CLASS = {
  idle: "",
  loading: "is-loading tw:pointer-events-auto",
} as const;
const QUERY_MODEL_LABEL_CLASS = "query-model-label tw:text-text-main";
// 已配置模型不在可选列表中时，直接用红色提示顶替模型名，避免按钮旁再挂一条重复文案。
const QUERY_MODEL_LABEL_UNAVAILABLE_CLASS =
  "query-model-label query-model-label-unavailable tw:text-danger";
const QUERY_MODEL_ERROR_CLASS =
  "query-model-error tw:max-w-[220px] tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap tw:text-xs tw:text-danger";
const QUERY_SETTINGS_MENU_ITEM_CLASS =
  "query-settings-menu-item tw:inline-flex tw:items-center tw:justify-between tw:gap-1.5 tw:text-[13px] tw:[&_.material-icon]:text-sm";
export const MODEL_SWITCH_FEEDBACK_MS = 1000;

type ModelOptionsStatus = "idle" | "loaded" | "empty" | "failed";

type ModelCatalog = {
  agentKey: string;
  options?: ReturnType<typeof normalizeCoderModelOptionsResponse>;
  loading: boolean;
  refreshFailed?: boolean;
};

const EMPTY_MODEL_OPTIONS = {
  models: [],
  reasoningEfforts: [],
  serviceTiers: filterServiceTierOptions([]),
};

type AgentModelDefaults = {
  defaultModelKey?: string;
  defaultReasoningEffort?: QueryReasoningEffort;
  defaultServiceTier?: QueryServiceTier;
};

function toText(value: unknown): string {
  return String(value || "").trim();
}

export function toAgentConfigKey(value: unknown): string {
  const key = toText(value);
  return key.startsWith("agent:") ? key.slice("agent:".length).trim() : key;
}

function toConfigText(value: unknown): string {
  return typeof value === "string" || typeof value === "number"
    ? String(value).trim()
    : "";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function getRecord(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}

function getModelKey(value: unknown): string {
  const direct = toConfigText(value);
  if (direct) return direct;
  if (!isRecord(value)) return "";
  return (
    toConfigText(value.key) ||
    toConfigText(value.modelKey) ||
    toConfigText(value.id)
  );
}

export function normalizeCoderModelOptionsResponse(response: unknown): {
  models: CoderModelOption[];
  reasoningEfforts: ReasoningEffortOption[];
  serviceTiers: ServiceTierOption[];
  recognized: boolean;
} {
  const topLevel = isRecord(response) ? response : {};
  const data = isRecord(topLevel.data) ? topLevel.data : null;
  const nestedData = data && isRecord(data.data) ? data.data : null;
  const candidates = [
    data,
    nestedData,
    isRecord(response) ? response : null,
  ].filter((candidate): candidate is Record<string, unknown> =>
    Boolean(candidate),
  );

  for (const candidate of candidates) {
    if (
      !Array.isArray(candidate.models) &&
      !Array.isArray(candidate.reasoningEfforts)
    ) {
      continue;
    }
    return {
      models: filterModelOptions(candidate.models),
      reasoningEfforts: filterReasoningOptions(candidate.reasoningEfforts),
      serviceTiers: filterServiceTierOptions(candidate.serviceTiers),
      recognized: true,
    };
  }

  return {
    models: [],
    reasoningEfforts: [],
    serviceTiers: filterServiceTierOptions([]),
    recognized: false,
  };
}

export function resolveCoderAgentDefaultModelOverride(
  currentWorker: Pick<CurrentWorkerSummary, "raw"> | null | undefined,
): QueryModelOverride {
  const raw = getRecord(currentWorker?.raw);
  const key = getModelKey(raw.modelKey);
  const reasoningEffort = normalizeReasoningEffort(raw.reasoningEffort);
  const serviceTier = normalizeOptionalModelServiceTier(raw.serviceTier);
  return {
    ...(key ? {key} : {}),
    ...(reasoningEffort ? {reasoningEffort} : {}),
    ...(serviceTier && serviceTier !== "STANDARD" ? {serviceTier} : {}),
  };
}

export function buildPersistedModelConfigOverride({
  current,
  patch,
  defaults,
}: {
  current: QueryModelOverride;
  patch: QueryModelOverride;
  defaults: AgentModelDefaults;
}): QueryModelOverride {
  const key = patch.key || current.key || defaults.defaultModelKey || "";
  const reasoningEffort =
    patch.reasoningEffort ||
    current.reasoningEffort ||
    defaults.defaultReasoningEffort ||
    "MEDIUM";
  const hasPatchServiceTier = Object.prototype.hasOwnProperty.call(
    patch,
    "serviceTier",
  );
  const serviceTier = hasPatchServiceTier
    ? patch.serviceTier
    : current.serviceTier;
  return {
    ...(key ? { key } : {}),
    reasoningEffort,
    ...(serviceTier ? { serviceTier } : {}),
  };
}

export function currentAgentFromModelConfig(
  existing: Agent | undefined,
  response: AgentModelConfigResponse,
): Agent {
  const key = response.agentKey || existing?.key || "";
  return {
    ...(existing || {}),
    key,
    name: existing?.name || key,
    modelKey: response.modelKey,
    reasoningEffort: response.reasoningEffort,
    serviceTier: response.serviceTier,
  };
}

export const QuerySettingsControls: React.FC<QuerySettingsControlsProps> = ({
  accessLevel: requestedAccessLevel,
  defaultAccessLevel = "ask_for_approval",
  accessPending = false,
  accessDisabled = false,
  compact = false,
  disabled = false,
  modelOverride,
  onAccessLevelChange,
  onModelOverrideChange,
  showModelSelector = true,
  interactionConfig,
}) => {
  const { state, dispatch } = useAppContext();
  const accessLevel = requestedAccessLevel === "default"
    ? defaultAccessLevel === "default" ? "ask_for_approval" : defaultAccessLevel
    : requestedAccessLevel;
  const { t } = useI18n();
  const messageApi = useAppMessage();
  const currentWorker = resolveCurrentWorkerSummary(state);
  const modelAllowed = interactionConfig?.model === true;
  const shouldShowModelControls = showModelSelector && modelAllowed;
  const agentKey =
    currentWorker?.type === "agent"
      ? toAgentConfigKey(currentWorker.sourceId) ||
        toAgentConfigKey(currentWorker.row?.sourceId) ||
        toAgentConfigKey(currentWorker.raw?.key) ||
        toAgentConfigKey(currentWorker.key) ||
        toAgentConfigKey(currentWorker.row?.key)
      : "";
  const [catalog, setCatalog] = useState<ModelCatalog | null>(null);
  // 在新请求的 effect 执行前，菜单也只能使用当前完整 agentKey 的结果。
  const currentCatalog = catalog?.agentKey === agentKey ? catalog : null;
  const { models, reasoningEfforts, serviceTiers } = currentCatalog?.options ?? EMPTY_MODEL_OPTIONS;
  const modelsLoading = currentCatalog?.loading ?? Boolean(agentKey && shouldShowModelControls);
  const modelOptionsStatus: ModelOptionsStatus = currentCatalog?.options
    ? (models.length || reasoningEfforts.length ? "loaded" : "empty")
    : (modelsLoading || !currentCatalog ? "idle" : "failed");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const refreshAgentKeyRef = useRef<string | null>(null);
  const [modelSaveFeedback, setModelSaveFeedback] = useState<"switching" | "pending" | "saved" | null>(null);
  const [accessMenuOpen, setAccessMenuOpen] = useState(false);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [modelFlySeq, setModelFlySeq] = useState(0);
  const [isModelFlying, setIsModelFlying] = useState(false);
  // Agent 默认模型的保存逐个串行；连续选择时只提交最后一次。
  const modelSaveSeqRef = useRef(0);
  const modelSaveChainRef = useRef<Promise<void>>(Promise.resolve());
  const modelFlyGhostRef = useRef<ReturnType<typeof captureModelName>>(null);
  const modelFlyStopRef = useRef<(() => void) | null>(null);
  const modelFlyLabelRef = useRef<HTMLSpanElement>(null);

  useEffect(() => () => {
    modelFlyStopRef.current?.();
    modelFlyStopRef.current = null;
    modelFlyGhostRef.current?.remove();
    modelFlyGhostRef.current = null;
  }, []);

  useEffect(() => {
    if (!modelFlySeq) return;
    const ghost = modelFlyGhostRef.current;
    modelFlyGhostRef.current = null;
    if (!ghost) {
      setIsModelFlying(false);
      return;
    }
    let active = true;
    let fallbackTimer: ReturnType<typeof setTimeout> | undefined;
    const finishFly = () => {
      if (!active) return;
      active = false;
      if (fallbackTimer !== undefined) clearTimeout(fallbackTimer);
      modelFlyStopRef.current = null;
      setIsModelFlying(false);
    };
    const stop = modelFlyLabelRef.current ? ghost.fly(modelFlyLabelRef.current, finishFly) : null;
    if (!stop) {
      ghost.remove();
      setIsModelFlying(false);
      return;
    }
    modelFlyStopRef.current = () => {
      active = false;
      if (fallbackTimer !== undefined) clearTimeout(fallbackTimer);
      stop();
    };
    // 浏览器未派发动画结束事件时也能恢复目标文本可见。
    fallbackTimer = setTimeout(() => {
      stop();
      finishFly();
    }, MODEL_FLY_DURATION_MS + 60);
    return () => {
      active = false;
      if (fallbackTimer !== undefined) clearTimeout(fallbackTimer);
      modelFlyStopRef.current = null;
      stop();
    };
  }, [modelFlySeq]);

  useEffect(() => {
    if (modelSaveFeedback === "switching") {
      // 慢请求先解锁，保留 pending 以便回执到达时提示。
      const timer = setTimeout(() => setModelSaveFeedback("pending"), MODEL_SWITCH_FEEDBACK_MS);
      return () => clearTimeout(timer);
    }
    if (modelSaveFeedback !== "saved" || isModelFlying) return;
    const timer = setTimeout(() => setModelSaveFeedback(null), MODEL_SWITCH_FEEDBACK_MS);
    return () => clearTimeout(timer);
  }, [isModelFlying, modelSaveFeedback]);

  useEffect(() => {
    const force = refreshAgentKeyRef.current === agentKey;
    refreshAgentKeyRef.current = null;
    if (!shouldShowModelControls || !agentKey) {
      setCatalog(null);
      setModelSaveFeedback(null);
      return;
    }

    let cancelled = false;
    setCatalog(previous => ({
      agentKey,
      loading: true,
      options: force && previous?.agentKey === agentKey ? previous.options : undefined,
    }));
    void getModelOptions(agentKey, { force })
      .then(response => {
        if (cancelled) return;
        const options = normalizeCoderModelOptionsResponse(response);
        if (!options.recognized) {
          console.warn("[QuerySettingsControls] Unrecognized model options response", response);
        }
        setCatalog({ agentKey, loading: false, options });
      })
      .catch(() => {
        if (cancelled) return;
        setCatalog(previous => ({
          agentKey,
          loading: false,
          options: previous?.options,
          refreshFailed: force,
        }));
      });
    return () => {
      cancelled = true;
    };
  }, [agentKey, shouldShowModelControls, loadAttempt]);

  // Desktop 的侧栏与 Composer 分处宿主和 guest 两个文档，切换对话的点击
  // 不会进入 guest，Dropdown 收不到 outside-click；会话切换一开始 composer
  // 就整体进入不可用，这里同时收起两个菜单，避免浮层跨会话残留。
  useEffect(() => {
    if (!disabled) return;
    setAccessMenuOpen(false);
    setModelMenuOpen(false);
  }, [disabled]);
  useEffect(() => {
    if (!accessMenuOpen && !modelMenuOpen) return;
    const close = () => {
      setAccessMenuOpen(false);
      setModelMenuOpen(false);
    };
    window.addEventListener("agent:compact-floating-chat", close);
    return () => window.removeEventListener("agent:compact-floating-chat", close);
  }, [accessMenuOpen, modelMenuOpen]);
  // 权限与模型都按原 chat/agent 的状态展示，切换后旧菜单没有意义。
  useEffect(() => {
    setAccessMenuOpen(false);
    setModelMenuOpen(false);
    modelFlyStopRef.current?.();
    modelFlyStopRef.current = null;
    modelFlyGhostRef.current?.remove();
    modelFlyGhostRef.current = null;
    setIsModelFlying(false);
    setModelSaveFeedback(null);
  }, [agentKey, state.chatId]);

  const mobile = isMobilePath(typeof window === "undefined" ? undefined : window.location?.pathname);
  const accessLabel = t(`composer.query.access.${accessLevel}`);
  const accessButtonTitle = compact
    ? `${t("composer.query.access.title")} · ${accessLabel}`
    : t("composer.query.access.title");
  const accessItems = useMemo<MenuProps["items"]>(
    () =>
      [
      ...ACCESS_LEVELS.map((value) => ({
        key: value,
        className: ACCESS_LEVEL_MENU_OPTION_CLASS,
        label: (
          <span
            className={ACCESS_LEVEL_MENU_ITEM_CLASS[value]}
          >
            <span className={QUERY_SETTINGS_MENU_ITEM_CLASS}>
              <MaterialIcon
                name={ACCESS_LEVEL_ICON[value]}
                className="ui-icon-hover-24-target"
              />
              <span>{t(`composer.query.access.${value}`)}</span>
            </span>
          </span>
        ),
        extra: value === accessLevel ? <MaterialIcon name="check" /> : null,
      }))],
    [accessLevel, t],
  );

  const resolvedDefaultOverride = useMemo(
    () => resolveCoderAgentDefaultModelOverride(currentWorker),
    [currentWorker],
  );

  const modelKey =
    modelOverride.key ||
    resolvedDefaultOverride.key ||
    "";
  const reasoningEffort = modelOverride.key
    ? modelOverride.reasoningEffort
    : resolvedDefaultOverride.reasoningEffort;
  const serviceTier =
    normalizeModelServiceTier(
      modelOverride.key ? modelOverride.serviceTier : resolvedDefaultOverride.serviceTier,
    ) || "STANDARD";
  const loadingModelOptions = modelsLoading || modelOptionsStatus === "idle";
  const selectedModelLabel = modelKey
    ? getSelectedModelLabel(models, modelKey)
    : t(loadingModelOptions ? "composer.query.model.loading"
      : modelOptionsStatus === "failed" ? "composer.query.model.loadFailed"
      : "composer.query.model.empty");
  const selectedReasoningLabel = reasoningEffort
    ? t(`composer.query.reasoning.${reasoningEffort}`)
    : t(loadingModelOptions ? "composer.query.model.loading" : "composer.query.reasoning.default");
  const showFastBadge = serviceTier === "FAST";
  const queryModelButtonStateClass = modelsLoading
    ? QUERY_MODEL_BUTTON_STATE_CLASS.loading
    : QUERY_MODEL_BUTTON_STATE_CLASS.idle;
  const modelUnavailable = Boolean(modelKey) &&
    (modelOptionsStatus === "loaded" || modelOptionsStatus === "empty") &&
    !models.some(model => model.key === modelKey);
  const modelUnavailableText = modelUnavailable
    ? t("composer.query.model.unavailable")
    : "";
  const modelRefreshFailedText = currentCatalog?.refreshFailed
    ? t("composer.query.model.refreshFailed")
    : "";
  const modelFeedbackText = modelSaveFeedback === "saved"
    ? t("composer.query.model.savedAsDefault")
    : modelSaveFeedback === "switching" ? t("composer.query.model.switching") : "";
  const modelErrorText = modelRefreshFailedText || modelUnavailableText;
  // 非紧凑模式把不可用提示放在模型名位置；紧凑模式只有图标，仍用外部提示兜底。
  const showDetachedModelError = Boolean(
    shouldShowModelControls &&
      !modelFeedbackText &&
      (modelRefreshFailedText || (compact && modelUnavailableText)),
  );
  const modelButtonTitle = compact
    ? [
        t("composer.query.model.title"),
        modelFeedbackText || selectedModelLabel,
        modelFeedbackText ? "" : selectedReasoningLabel,
        modelFeedbackText ? "" : modelErrorText,
      ].filter(Boolean).join(" · ")
    : modelFeedbackText || modelErrorText || t("composer.query.model.title");
  const modelButtonDisabled = disabled || modelSaveFeedback === "switching";
  const showSavedTooltip = !modelMenuOpen && !isModelFlying && modelSaveFeedback === "saved";
  const modelTooltip = showSavedTooltip ? (
    <div>{modelFeedbackText}</div>
  ) : !modelMenuOpen && !mobile ? (
    <div className={compact ? "query-model-tooltip" : undefined}>
      <div>{t("composer.query.model.tooltip")}</div>
      {modelErrorText ? <div className="query-model-tooltip-error">{modelErrorText}</div> : null}
      {compact ? (
        <>
          <div>{t("composer.query.model.tooltipLabel")}: {selectedModelLabel}</div>
          <div>{t("composer.query.reasoning.tooltipLabel")}: {selectedReasoningLabel}</div>
        </>
      ) : null}
    </div>
  ) : !modelMenuOpen && compact ? (
    <div>
      <div>{t("composer.query.model.tooltip")}</div>
      {modelErrorText ? <div>{modelErrorText}</div> : null}
      <div>{t("composer.query.model.tooltipLabel")}: {selectedModelLabel}</div>
      <div>{t("composer.query.reasoning.tooltipLabel")}: {selectedReasoningLabel}</div>
    </div>
  ) : undefined;

  const handleRefreshModels = useCallback(() => {
    if (!agentKey || modelsLoading || modelButtonDisabled) return;
    refreshAgentKeyRef.current = agentKey;
    setLoadAttempt((attempt) => attempt + 1);
  }, [agentKey, modelButtonDisabled, modelsLoading]);

  const persistModelConfig = async (nextOverride: QueryModelOverride, row?: HTMLElement) => {
    const nextModelKey = String(nextOverride.key || "").trim();
    if (!agentKey || !nextModelKey) return;
    const nextReasoningEffort = nextOverride.reasoningEffort || "MEDIUM";
    const persistedOverride: QueryModelOverride = {
      key: nextModelKey,
      reasoningEffort: nextReasoningEffort,
      ...(state.chatId ? { serviceTier: nextOverride.serviceTier || "STANDARD" }
        : nextOverride.serviceTier ? { serviceTier: nextOverride.serviceTier } : {}),
    };
    const remoteModel = ["PROXY", "CHANNEL"].includes(String(currentWorker?.raw?.mode || "").toUpperCase());
    if (state.chatId || remoteModel) {
      onModelOverrideChange(persistedOverride);
      return;
    }
    modelFlyStopRef.current?.();
    modelFlyStopRef.current = null;
    modelFlyGhostRef.current?.remove();
    const capturedGhost = compact ? null : captureModelName(row);
    modelFlyGhostRef.current = capturedGhost;
    setIsModelFlying(Boolean(capturedGhost));
    if (capturedGhost) setModelFlySeq((value) => value + 1);
    // 选择立即生效，后台异步保存默认配置，currentAgent 仍只由服务端确认的结果更新。
    const pendingTarget = { scope: resolveComposerAccessScope(state.accessToken), chatId: "", agentKey };
    const currentAgent = state.currentAgent || undefined;
    const seq = ++modelSaveSeqRef.current;
    dispatch({ type: "SET_PENDING_AGENT_MODEL", target: pendingTarget, value: persistedOverride });
    setModelMenuOpen(false);
    setModelSaveFeedback("switching");
    const save = async () => {
      if (seq !== modelSaveSeqRef.current) return;
      try {
        const response = await updateAgentModelConfig({
          agentKey,
          modelKey: nextModelKey,
          reasoningEffort: nextReasoningEffort,
          serviceTier: nextOverride.serviceTier || null,
        });
        const detail = response.data;
        const updated = currentAgentFromModelConfig(currentAgent, detail);
        dispatch({ type: "PATCH_CURRENT_AGENT", agentKey: detail.agentKey || agentKey, patch: {
          modelKey: updated.modelKey, reasoningEffort: updated.reasoningEffort, serviceTier: updated.serviceTier,
        } });
        if (seq !== modelSaveSeqRef.current) return;
        dispatch({ type: "SET_PENDING_AGENT_MODEL", target: pendingTarget, value: null });
        // 切换会话或智能体会清空反馈，迟到的回执不能在新位置显示。
        setModelSaveFeedback(previous => previous ? "saved" : null);
      } catch (error) {
        if (seq !== modelSaveSeqRef.current) return;
        modelFlyStopRef.current?.();
        modelFlyStopRef.current = null;
        modelFlyGhostRef.current?.remove();
        modelFlyGhostRef.current = null;
        setIsModelFlying(false);
        setModelSaveFeedback(null);
        dispatch({ type: "SET_PENDING_AGENT_MODEL", target: pendingTarget, value: null });
        void messageApi.error((error as Error).message);
      }
    };
    modelSaveChainRef.current = modelSaveChainRef.current.then(save);
    await modelSaveChainRef.current;
  };

  const modelItems = useMemo<MenuProps["items"]>(
    () =>
      buildModelMenuItems({
        models,
        reasoningEfforts,
        serviceTiers,
        modelOverride,
        selectedModelKey: modelKey,
        selectedReasoningEffort: reasoningEffort,
        selectedServiceTier: serviceTier,
        modelsLoading,
        status: modelOptionsStatus,
        modelListAction:
          shouldShowModelControls && agentKey
            ? {
                label: t("composer.query.model.refresh"),
                busy: modelsLoading,
                disabled: modelButtonDisabled,
                onTrigger: handleRefreshModels,
              }
            : undefined,
        t,
      }),
    [
      agentKey,
      handleRefreshModels,
      modelButtonDisabled,
      modelOverride,
      modelOptionsStatus,
      models,
      modelsLoading,
      reasoningEfforts,
      modelKey,
      reasoningEffort,
      serviceTier,
      serviceTiers,
      shouldShowModelControls,
      t,
    ],
  );

  const onModelMenuClick: MenuProps["onClick"] = ({ key, domEvent }) => {
    if (modelButtonDisabled) return;
    const textKey = String(key);
    if (textKey.startsWith("model:")) {
      const encoded = textKey.slice("model:".length);
      if (!encoded) return;
      const nextModelKey = decodeURIComponent(encoded);
      const nextModel = models.find((model) => toText(model.key) === nextModelKey);
      if (!nextModel) return;
      const currentServiceTier = serviceTier;
      void persistModelConfig({
        ...buildPersistedModelConfigOverride({
          current: modelOverride,
          patch: {
            key: nextModelKey,
            serviceTier:
              serviceTierSupportedByModel(currentServiceTier, nextModel) &&
              currentServiceTier !== "STANDARD"
                ? currentServiceTier
                : undefined,
          },
          defaults: {
            defaultModelKey:
              resolvedDefaultOverride.key,
            defaultReasoningEffort:
              resolvedDefaultOverride.reasoningEffort,
            defaultServiceTier:
              resolvedDefaultOverride.serviceTier,
          },
        }),
      }, domEvent?.currentTarget as HTMLElement | undefined);
      return;
    }
    if (textKey.startsWith("reasoning:")) {
      const effort = normalizeReasoningEffort(
        textKey.slice("reasoning:".length),
      );
      if (!effort) return;
      void persistModelConfig({
        ...buildPersistedModelConfigOverride({
          current: modelOverride,
          patch: { reasoningEffort: effort },
          defaults: {
            defaultModelKey:
              resolvedDefaultOverride.key,
            defaultReasoningEffort:
              resolvedDefaultOverride.reasoningEffort,
            defaultServiceTier:
              resolvedDefaultOverride.serviceTier,
          },
        }),
      });
      return;
    }
    if (textKey.startsWith("serviceTier:")) {
      const serviceTier = normalizeModelServiceTier(
        textKey.slice("serviceTier:".length),
      );
      if (!serviceTier) return;
      void persistModelConfig({
        ...buildPersistedModelConfigOverride({
          current: modelOverride,
          patch: {
            ...(serviceTier === "STANDARD"
              ? { serviceTier: undefined }
              : { serviceTier }),
          },
          defaults: {
            defaultModelKey:
              resolvedDefaultOverride.key,
            defaultReasoningEffort:
              resolvedDefaultOverride.reasoningEffort,
            defaultServiceTier:
              resolvedDefaultOverride.serviceTier,
          },
        }),
      });
    }
  };

  const accessDropdown = (
    <Dropdown
      disabled={accessDisabled || accessPending}
      open={accessMenuOpen && !accessDisabled && !accessPending}
      onOpenChange={setAccessMenuOpen}
      menu={{
        className: presentationClasses("query-settings-menu"),
        items: accessItems,
        onClick: ({ key }) => onAccessLevelChange(key as QueryAccessLevel),
        selectedKeys: [accessLevel],
      }}
      placement="topRight"
      trigger={["click"]}
    >
      <UiButton
        className={`${compact ? QUERY_SETTINGS_ICON_BUTTON_CLASS : `${QUERY_SETTINGS_BUTTON_CLASS} ui-icon-hover-24`} ${ACCESS_LEVEL_BUTTON_CLASS[accessLevel]}`.trim()}
        variant="ghost"
        size="sm"
        iconOnly={compact}
        disabled={accessDisabled || accessPending}
        loading={accessPending}
        aria-label={compact ? accessButtonTitle : undefined}
        onClick={(event) => event.preventDefault()}
      >
        <MaterialIcon
          name={ACCESS_LEVEL_ICON[accessLevel]}
          className={compact ? undefined : "ui-icon-hover-24-target"}
        />
        {!compact && <>
          <span>{accessLabel}</span>
          <MaterialIcon name="expand_more" />
        </>}
      </UiButton>
    </Dropdown>
  );

  return (
    <div className={QUERY_SETTINGS_CONTROLS_CLASS}>
      {(interactionConfig?.accessLevel ?? true) && (mobile ? accessDropdown : (
        <ComposerTooltip
          title={t("composer.query.access.tooltip")}
          suppressed={accessMenuOpen}
        >
          <span className="tw:inline-flex tw:flex-none">{accessDropdown}</span>
        </ComposerTooltip>
      ))}
      {shouldShowModelControls ? (
        <ComposerTooltip title={modelTooltip} placement="top" trigger={["hover", "focus"]} suppressed={modelMenuOpen} open={!modelTooltip ? false : showSavedTooltip || undefined}>
          <span
            className="tw:inline-flex tw:flex-none"
            tabIndex={compact && modelButtonDisabled ? 0 : undefined}
            aria-label={compact && modelButtonDisabled ? modelButtonTitle : undefined}
          >
            <ModelOptionsDropdown
              key={agentKey}
              open={modelMenuOpen && !modelButtonDisabled}
              onOpenChange={(nextOpen) => {
                if (modelButtonDisabled) {
                  setModelMenuOpen(false);
                  return;
                }
                setModelMenuOpen(nextOpen);
                if (nextOpen) {
                  setModelSaveFeedback(current => current === "saved" ? null : current);
                }
                if (nextOpen && modelOptionsStatus === "failed") {
                  setLoadAttempt(attempt => attempt + 1);
                }
              }}
              disabled={modelButtonDisabled}
              menu={{
                className: presentationClasses("query-settings-menu"),
                items: modelItems,
                onClick: onModelMenuClick,
              }}
              placement="topRight"
              trigger={["click"]}
            >
              <UiButton
                className={`${compact ? QUERY_SETTINGS_ICON_BUTTON_CLASS : QUERY_SETTINGS_BUTTON_CLASS} ${QUERY_MODEL_BUTTON_CLASS} ${queryModelButtonStateClass} ${!disabled && modelSaveFeedback === "switching" ? QUERY_MODEL_SWITCHING_CLASS : ""}`.trim()}
                variant="ghost"
                size="sm"
                iconOnly={compact}
                disabled={modelButtonDisabled}
                style={compact && modelButtonDisabled ? { pointerEvents: "none" } : undefined}
                aria-label={modelButtonTitle}
                onClick={(event) => event.preventDefault()}
              >
                {compact ? (
                  <MaterialIcon name="brain" />
                ) : (
                  <>
                    {showFastBadge ? <MaterialIcon name="bolt" /> : null}
                    <span
                      ref={modelFlyLabelRef}
                      className={
                        modelUnavailable
                          ? QUERY_MODEL_LABEL_UNAVAILABLE_CLASS
                          : QUERY_MODEL_LABEL_CLASS
                      }
                    >
                      {modelUnavailable ? modelUnavailableText : selectedModelLabel}
                    </span>
                    {modelUnavailable ? null : (
                      <span>{selectedReasoningLabel}</span>
                    )}
                    <MaterialIcon name="expand_more" />
                  </>
                )}
              </UiButton>
            </ModelOptionsDropdown>
          </span>
        </ComposerTooltip>
      ) : null}
      {showDetachedModelError ? (
        <span className={QUERY_MODEL_ERROR_CLASS}>{modelErrorText}</span>
      ) : null}
    </div>
  );
};
