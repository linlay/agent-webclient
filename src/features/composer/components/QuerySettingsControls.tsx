import { bindCssModuleClasses } from "@/shared/utils/cssModuleClasses";
import modelPresentation from "@/features/model-config/components/ModelMenu.module.css";
import composerPresentation from "@/features/composer/components/ComposerPresentation.module.css";
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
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
  updateChatModel,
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
import { readComposerModelKeyLocked } from "@/features/composer/lib/composerModelSelection";
const presentationClasses = bindCssModuleClasses({ ...modelPresentation, ...composerPresentation });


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
const QUERY_SETTINGS_ICON_BUTTON_CLASS =
  "query-settings-btn tw:!h-8 tw:!min-h-8 tw:!w-8 tw:!min-w-8 tw:flex-none tw:!rounded-lg tw:!p-0 tw:text-text-muted tw:[&_.material-icon]:text-xl";
const QUERY_MODEL_BUTTON_STATE_CLASS = {
  idle: "",
  loading: "is-loading tw:pointer-events-auto",
} as const;
const QUERY_MODEL_LABEL_CLASS = "query-model-label tw:text-text-main";
const QUERY_MODEL_LOCK_ICON_CLASS = "query-model-lock-icon tw:flex-none tw:text-text-muted";
// 已配置模型不在可选列表中时，直接用红色提示顶替模型名，避免按钮旁再挂一条重复文案。
const QUERY_MODEL_LABEL_UNAVAILABLE_CLASS =
  "query-model-label query-model-label-unavailable tw:text-danger";
const QUERY_MODEL_ERROR_CLASS =
  "query-model-error tw:max-w-[220px] tw:overflow-hidden tw:text-ellipsis tw:whitespace-nowrap tw:text-xs tw:text-danger";
const QUERY_SETTINGS_MENU_ITEM_CLASS =
  "query-settings-menu-item tw:inline-flex tw:items-center tw:justify-between tw:gap-1.5 tw:text-[13px] tw:[&_.material-icon]:text-sm";
export const MODEL_SAVED_HOLD_MS = 1500;
export const MODEL_ROLL_DURATION_MS = 300;
const useIsomorphicLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;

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
  const [savingItemKey, setSavingItemKey] = useState<string | null>(null);
  const savingItemKeyRef = useRef<string | null>(null);
  const [savedRollPhase, setSavedRollPhase] = useState<"idle" | "saved" | "rolling">("idle");
  const [accessMenuOpen, setAccessMenuOpen] = useState(false);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  // Agent 默认模型的保存逐个串行；连续选择时只提交最后一次。
  const modelSaveSeqRef = useRef(0);
  const modelSaveChainRef = useRef<Promise<void>>(Promise.resolve());
  const modelLabelSlotRef = useRef<HTMLSpanElement>(null);
  const modelLabelEnteringRef = useRef<HTMLSpanElement>(null);
  const savedLabelWidthRef = useRef<number | null>(null);
  const savedRollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const resetSavedRoll = useCallback(() => {
    if (savedRollTimerRef.current !== null) {
      clearTimeout(savedRollTimerRef.current);
      savedRollTimerRef.current = null;
    }
    savedLabelWidthRef.current = null;
    const slot = modelLabelSlotRef.current;
    if (slot) {
      slot.style.width = "";
      slot.style.transition = "";
    }
    setSavedRollPhase("idle");
  }, []);

  useEffect(() => () => {
    if (savedRollTimerRef.current !== null) {
      clearTimeout(savedRollTimerRef.current);
      savedRollTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (savedRollPhase !== "saved") return;
    const timer = setTimeout(() => {
      if (savedRollTimerRef.current === timer) savedRollTimerRef.current = null;
      if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
        resetSavedRoll();
        return;
      }
      savedLabelWidthRef.current = modelLabelSlotRef.current?.getBoundingClientRect().width ?? null;
      setSavedRollPhase("rolling");
    }, MODEL_SAVED_HOLD_MS);
    savedRollTimerRef.current = timer;
    return () => {
      clearTimeout(timer);
      if (savedRollTimerRef.current === timer) savedRollTimerRef.current = null;
    };
  }, [savedRollPhase, resetSavedRoll]);

  useIsomorphicLayoutEffect(() => {
    if (savedRollPhase !== "rolling") return;
    const slot = modelLabelSlotRef.current;
    const entering = modelLabelEnteringRef.current;
    const fromWidth = savedLabelWidthRef.current;
    const toWidth = entering?.getBoundingClientRect().width ?? 0;
    if (slot && fromWidth && fromWidth > 0 && toWidth > 0) {
      slot.style.transition = "none";
      slot.style.width = `${Math.ceil(fromWidth)}px`;
      void slot.offsetWidth;
      slot.style.transition = `width ${MODEL_ROLL_DURATION_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`;
      slot.style.width = `${Math.ceil(toWidth)}px`;
    }
    const timer = setTimeout(() => {
      if (savedRollTimerRef.current === timer) savedRollTimerRef.current = null;
      resetSavedRoll();
    }, MODEL_ROLL_DURATION_MS);
    savedRollTimerRef.current = timer;
    return () => {
      clearTimeout(timer);
      if (savedRollTimerRef.current === timer) savedRollTimerRef.current = null;
    };
  }, [savedRollPhase, resetSavedRoll]);

  useEffect(() => {
    const force = refreshAgentKeyRef.current === agentKey;
    refreshAgentKeyRef.current = null;
    if (!shouldShowModelControls || !agentKey) {
      setCatalog(null);
      resetSavedRoll();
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
    modelSaveSeqRef.current += 1;
    savingItemKeyRef.current = null;
    setSavingItemKey(null);
    setAccessMenuOpen(false);
    setModelMenuOpen(false);
    resetSavedRoll();
  }, [agentKey, state.chatId, resetSavedRoll]);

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
  const modelErrorText = modelRefreshFailedText || modelUnavailableText;
  const modelKeyLocked = readComposerModelKeyLocked(state, {
    scope: resolveComposerAccessScope(state.accessToken),
    chatId: state.chatId || "",
    agentKey,
  });
  const modelKeyLockedText = modelKeyLocked ? t("composer.query.model.keyLockedTooltip") : "";
  // 非紧凑模式把不可用提示放在模型名位置；紧凑模式只有图标，仍用外部提示兜底。
  const showDetachedModelError = Boolean(
    shouldShowModelControls &&
      (modelRefreshFailedText || (compact && modelUnavailableText)),
  );
  const modelButtonTitle = compact
    ? [
        modelKeyLockedText || t("composer.query.model.title"),
        selectedModelLabel,
        selectedReasoningLabel,
        modelErrorText,
      ].filter(Boolean).join(" · ")
    : modelErrorText || modelKeyLockedText || t("composer.query.model.title");
  const modelButtonDisabled = disabled;
  const modelTooltipHeading = modelKeyLockedText || t("composer.query.model.tooltip");
  const modelTooltip = !modelMenuOpen && !mobile ? (
    <div className={compact ? "query-model-tooltip" : undefined}>
      <div>{modelTooltipHeading}</div>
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
      <div>{modelTooltipHeading}</div>
      {modelErrorText ? <div>{modelErrorText}</div> : null}
      <div>{t("composer.query.model.tooltipLabel")}: {selectedModelLabel}</div>
      <div>{t("composer.query.reasoning.tooltipLabel")}: {selectedReasoningLabel}</div>
    </div>
  ) : undefined;

  const handleRefreshModels = useCallback(() => {
    if (!agentKey || modelsLoading || modelButtonDisabled || savingItemKeyRef.current) return;
    refreshAgentKeyRef.current = agentKey;
    setLoadAttempt((attempt) => attempt + 1);
  }, [agentKey, modelButtonDisabled, modelsLoading]);

  const persistModelConfig = async (nextOverride: QueryModelOverride, savingKey?: string) => {
    const nextModelKey = String(nextOverride.key || "").trim();
    if (!agentKey || !nextModelKey) return;
    const nextReasoningEffort = nextOverride.reasoningEffort || "MEDIUM";
    const remoteModel = ["PROXY", "CHANNEL"].includes(String(currentWorker?.raw?.mode || "").toUpperCase());
    if (remoteModel) {
      const persistedOverride: QueryModelOverride = {
        key: nextModelKey,
        reasoningEffort: nextReasoningEffort,
        ...(state.chatId ? { serviceTier: nextOverride.serviceTier || "STANDARD" }
          : nextOverride.serviceTier ? { serviceTier: nextOverride.serviceTier } : {}),
      };
      onModelOverrideChange(persistedOverride);
      setModelMenuOpen(false);
      return;
    }
    if (savingItemKeyRef.current !== null) return;
    if (state.chatId && modelKeyLocked && modelKey && nextModelKey !== modelKey) return;
    resetSavedRoll();
    const activeSavingKey = savingKey || `model:${nextModelKey}`;
    savingItemKeyRef.current = activeSavingKey;
    setSavingItemKey(activeSavingKey);
    const seq = ++modelSaveSeqRef.current;

    if (state.chatId) {
      const targetChatId = state.chatId;
      const save = async () => {
        if (seq !== modelSaveSeqRef.current) return;
        try {
          const response = await updateChatModel({
            chatId: targetChatId,
            model: {
              key: nextModelKey,
              reasoningEffort: nextReasoningEffort,
            },
          });
          const confirmed = response.data?.model;
          if ((response.code !== undefined && response.code !== 0) || !confirmed?.key || !confirmed?.reasoningEffort) {
            throw new Error(response.msg || t("composer.query.model.saveFailed"));
          }
          if (seq !== modelSaveSeqRef.current) return;
          onModelOverrideChange(confirmed);
          savingItemKeyRef.current = null;
          setSavingItemKey(null);
          setModelMenuOpen(false);
        } catch (error) {
          if (seq !== modelSaveSeqRef.current) return;
          savingItemKeyRef.current = null;
          setSavingItemKey(null);
          void messageApi.error((error as Error).message || t("composer.query.model.saveFailed"));
        }
      };
      modelSaveChainRef.current = modelSaveChainRef.current.then(save);
      await modelSaveChainRef.current;
      return;
    }

    // 等待服务端保存成功后再关闭面板并展示“已保存为默认”，避免未确认前提前关闭或误导。
    const pendingTarget = { scope: resolveComposerAccessScope(state.accessToken), chatId: "", agentKey };
    const currentAgent = state.currentAgent || undefined;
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
        savingItemKeyRef.current = null;
        setSavingItemKey(null);
        setModelMenuOpen(false);
        if (!compact) {
          setSavedRollPhase("saved");
        }
      } catch (error) {
        if (seq !== modelSaveSeqRef.current) return;
        savingItemKeyRef.current = null;
        setSavingItemKey(null);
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
        savingItemKey,
        modelKeyLocked,
        modelListAction:
          shouldShowModelControls && agentKey && !modelKeyLocked
            ? {
                label: t("composer.query.model.refresh"),
                busy: modelsLoading,
                disabled: Boolean(modelButtonDisabled || savingItemKey),
                onTrigger: handleRefreshModels,
              }
            : undefined,
        t,
      }),
    [
      agentKey,
      handleRefreshModels,
      modelButtonDisabled,
      modelKeyLocked,
      modelOverride,
      modelOptionsStatus,
      models,
      modelsLoading,
      reasoningEfforts,
      modelKey,
      reasoningEffort,
      savingItemKey,
      serviceTier,
      serviceTiers,
      shouldShowModelControls,
      t,
    ],
  );

  const onModelMenuClick: MenuProps["onClick"] = ({ key }) => {
    if (modelButtonDisabled || savingItemKeyRef.current !== null) return;
    const textKey = String(key);
    if (textKey.startsWith("model:")) {
      if (modelKeyLocked) return;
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
      }, `model:${nextModelKey}`);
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
      }, `reasoning:${effort}`);
      return;
    }
    if (textKey.startsWith("serviceTier:")) {
      const nextServiceTier = normalizeModelServiceTier(
        textKey.slice("serviceTier:".length),
      );
      if (!nextServiceTier) return;
      void persistModelConfig({
        ...buildPersistedModelConfigOverride({
          current: modelOverride,
          patch: {
            ...(nextServiceTier === "STANDARD"
              ? { serviceTier: undefined }
              : { serviceTier: nextServiceTier }),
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
      }, `serviceTier:${nextServiceTier}`);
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
        <ComposerTooltip title={modelTooltip} placement="top" trigger={["hover", "focus"]} suppressed={modelMenuOpen}>
          <span
            className="tw:inline-flex tw:flex-none"
            tabIndex={compact && modelButtonDisabled ? 0 : undefined}
            aria-label={compact && modelButtonDisabled ? modelButtonTitle : undefined}
          >
            <ModelOptionsDropdown
              key={agentKey}
              open={modelMenuOpen && !modelButtonDisabled}
              onOpenChange={(nextOpen, info) => {
                if (modelButtonDisabled) {
                  setModelMenuOpen(false);
                  return;
                }
                if (!nextOpen && savingItemKeyRef.current !== null && info?.source === "menu") {
                  return;
                }
                setModelMenuOpen(nextOpen);
                if (nextOpen) {
                  resetSavedRoll();
                  if (modelOptionsStatus === "failed") {
                    setLoadAttempt(attempt => attempt + 1);
                  }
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
                className={`${compact ? QUERY_SETTINGS_ICON_BUTTON_CLASS : QUERY_SETTINGS_BUTTON_CLASS} ${QUERY_MODEL_BUTTON_CLASS} ${queryModelButtonStateClass}`.trim()}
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
                    {modelKeyLocked ? (
                      <MaterialIcon
                        name="lock"
                        className={QUERY_MODEL_LOCK_ICON_CLASS}
                        aria-hidden="true"
                      />
                    ) : null}
                    <span
                      ref={modelLabelSlotRef}
                      data-model-roll-phase={savedRollPhase}
                      className={[
                        modelUnavailable
                          ? QUERY_MODEL_LABEL_UNAVAILABLE_CLASS
                          : QUERY_MODEL_LABEL_CLASS,
                        savedRollPhase !== "idle"
                          ? presentationClasses("query-model-label-slot")
                          : "",
                      ].filter(Boolean).join(" ")}
                    >
                      {savedRollPhase === "saved" ? (
                        <span className={presentationClasses("query-model-label-saved")}>
                          {t("composer.query.model.savedAsDefault")}
                        </span>
                      ) : savedRollPhase === "rolling" ? (
                        <>
                          <span
                            className={presentationClasses("query-model-label-saved query-model-label-roll-out")}
                            aria-hidden="true"
                          >
                            {t("composer.query.model.savedAsDefault")}
                          </span>
                          <span
                            ref={modelLabelEnteringRef}
                            className={presentationClasses("query-model-label-roll-in")}
                          >
                            {modelUnavailable ? modelUnavailableText : selectedModelLabel}
                          </span>
                        </>
                      ) : (
                        modelUnavailable ? modelUnavailableText : selectedModelLabel
                      )}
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
