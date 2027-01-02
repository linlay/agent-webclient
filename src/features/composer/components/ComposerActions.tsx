import { SEND_BUTTON_CLASS } from "./composerClasses";
import { bindCssModuleClasses } from "@/shared/utils/cssModuleClasses";
import timelinePresentation from "@/features/timeline/components/TimelinePresentation.module.css";
import composerPresentation from "@/features/composer/components/ComposerPresentation.module.css";
import { SkinVisual } from "@/shared/ui/SkinVisual";
import { ComposerSendIcon } from "./ComposerSendIcon";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ControlsForm } from "@/features/composer/components/ControlsForm";
import {
  AddMenuTrigger,
  type AddMenuTriggerProps,
} from "@/features/composer/components/ComposerAddMenu";
import { QuerySettingsControls } from "@/features/composer/components/QuerySettingsControls";
import { useComposerContext } from "@/features/composer/components/ComposerContext";
import { ComposerTooltip } from "@/features/composer/components/ComposerTooltip";
import { ComposerVoiceWaveform } from "@/features/composer/components/ComposerVoiceWaveform";
import type { ComposerContextReferenceInput } from "@/features/composer/lib/composerAttachments";
import type { QueryAccessLevel, QueryModelOverride } from "@/shared/data";
import { useI18n } from "@/shared/i18n";
import { MaterialIcon } from "@/shared/ui/MaterialIcon";
import { UiButton } from "@/shared/ui/UiButton";
import { Flex, Popover, Tooltip } from "antd";
import { useAgentConnectors } from "@/features/connectors/hooks/useAgentConnectors";
import { useConnectorPickerCatalog } from "@/features/connectors/hooks/useConnectorPickerCatalog";
import { ConnectorIcon } from "@/features/connectors/components/ConnectorIcon";
import { AgentConnectorPicker } from "@/features/connectors/components/AgentConnectorPicker";
import { orderConnectorsBuiltinLast } from "@/features/connectors/lib/connectorSelection";
import { isMobilePath } from "@/shared/utils/mobileRoutes";
import { BottomSheet } from "@/shared/ui/BottomSheet";
import { useOptionalAppContext } from "@/app/state/AppContext";
import type { SpeechInputState } from "@/features/composer/hooks/useSpeechInput";
const presentationClasses = bindCssModuleClasses({
  ...timelinePresentation,
  ...composerPresentation,
});

// 横向仍要裁掉溢出内容，但纵向不能裁：发送按钮的投影在行外，overflow-hidden 会把它切掉。
// clip 允许另一轴保持 visible。
const COMPOSER_CONTROL_ROW_CLASS =
  "composer-control-row tw:flex tw:w-full tw:items-center tw:gap-2.5 tw:overflow-x-clip";
const COMPOSER_PLUS_WRAP_CLASS =
  "composer-plus-wrap tw:relative tw:inline-flex tw:flex-1 tw:items-center tw:overflow-auto tw:whitespace-nowrap";
const CONTEXT_TOGGLE_BUTTON_CLASS =
  "composer-context-toggle-btn tw:group tw:!max-w-[160px] tw:!gap-1.5 tw:!px-2 tw:!text-[13px] tw:!text-text-muted tw:hover:!bg-bg-hover tw:hover:!text-ink-1";
const CONTEXT_TOGGLE_ICON_CLASS =
  "composer-context-toggle-icon tw:group-hover:hidden";
const CONTEXT_TOGGLE_CLOSE_ICON_CLASS =
  "composer-context-toggle-close-icon tw:hidden tw:scale-[.8] tw:text-lg tw:group-hover:inline-flex";
const CONTEXT_TOGGLE_LABEL_CLASS =
  "composer-context-toggle-label tw:overflow-hidden tw:text-ellipsis";
const PLAN_TOGGLE_SHORTCUT_CLASS =
  "plan-toggle-shortcut tw:rounded-md tw:bg-[var(--colorFillSecondary)] tw:px-[7px] tw:py-[5px] tw:text-[10px] tw:text-text-sub";
const VOICE_BUTTON_BASE_CLASS =
  "voice-btn tw:!grid tw:!h-8 tw:!min-h-8 tw:!w-8 tw:!min-w-8 tw:!place-items-center tw:!rounded-full tw:!border tw:!border-[color-mix(in_srgb,var(--line-soft)_90%,transparent)] tw:!bg-[color-mix(in_srgb,var(--bg-elev-2)_92%,var(--bg-input))] tw:!p-0 tw:hover:!border-[color-mix(in_srgb,var(--accent-electric)_22%,var(--line-strong))] tw:disabled:opacity-55 tw:[&_.material-icon]:text-[17px]";
// 激活态（录音中与起停过渡）统一实心黑白、无边框，hover 也不再描边。
const VOICE_BUTTON_ACTIVE_CLASS =
  "tw:!border-0 tw:!border-transparent tw:hover:!border-0 tw:hover:!border-transparent tw:!bg-[var(--ink)] tw:!text-[var(--bg-base)]";
const INTERRUPT_BUTTON_CLASS =
  "interrupt-btn tw:!h-8 tw:!min-h-8 tw:!w-8 tw:!min-w-8 tw:!flex-none tw:self-center tw:!rounded-lg tw:!border-0 tw:!p-0 tw:!text-[11px] tw:!font-bold tw:hover:!bg-[color-mix(in_srgb,var(--accent-danger)_10%,transparent)] tw:disabled:opacity-60";
// 已选连接器堆叠最多显示的图标数量
const CONNECTOR_STACK_MAX_ICONS = 3;

interface ComposerActionsProps extends Omit<
  AddMenuTriggerProps,
  | "disabled"
  | "loading"
  | "planningMode"
  | "editingMode"
  | "canUsePlanningMode"
  | "canUseEditingMode"
  | "currentChatId"
  | "canCaptureDesktopScreenshot"
  | "isCapturingDesktopScreenshot"
  | "onOpenFilePicker"
  | "onCaptureScreenshot"
  | "screenshotDisabledReason"
  | "onAddReference"
  | "onTogglePlanningMode"
  | "onEditingModeChange"
> {
  renderSettings?: (compact: boolean, disabled: boolean) => React.ReactNode;
  accessLevel: QueryAccessLevel;
  defaultAccessLevel?: QueryAccessLevel;
  accessDisabled?: boolean;
  accessPending?: boolean;
  isFrontendActive: boolean;
  isVoiceMode: boolean;
  isStreaming: boolean;
  interactionDisabled?: boolean;
  interruptDisabled?: boolean;
  statusNotice?: React.ReactNode;
  canCaptureDesktopScreenshot: boolean;
  isCapturingDesktopScreenshot: boolean;
  modelOverride: QueryModelOverride;
  planningMode: boolean;
  canUsePlanningMode: boolean;
  memoryOff?: boolean;
  onMemoryChange?: (off: boolean) => void;
  editingMode: boolean;
  canUseEditingMode: boolean;
  currentChatId: string;
  dictationEnabled: boolean;
  hasUploadingAttachments: boolean;
  speechListening: boolean;
  speechSupported: boolean;
  /** 听写会话的细分状态；缺省时按“正在录音”处理。 */
  speechState?: SpeechInputState | "unsupported";
  /** 麦克风分频段电平读取器；引用必须稳定，声纹按帧读取。 */
  readSpeechBands?: () => readonly number[];
  sendDisabled: boolean;
  onAccessLevelChange: (value: QueryAccessLevel) => void;
  onControlParamsChange: (params: Record<string, unknown>) => void;
  onModelOverrideChange: (value: QueryModelOverride) => void;
  onTogglePlanningMode: () => void;
  onEditingModeChange: (enabled: boolean) => void;
  onAddReference: (reference: ComposerContextReferenceInput) => void;
}

export const ComposerActions: React.FC<ComposerActionsProps> = (props) => {
  const hasAppContext = Boolean(useOptionalAppContext());
  if (!props.currentAgentKey || !hasAppContext || props.interactionConfig?.connectors === false) {
    return <ComposerActionsPure {...props} />;
  }
  return (
    <ComposerActionsWithConnectors
      {...props}
      currentAgentKey={props.currentAgentKey}
    />
  );
};

const ComposerActionsPure: React.FC<
  ComposerActionsProps & {
    enabledConnectors?: import("@/shared/data").ConnectorOption[];
  }
> = ({
  interactionConfig,
  renderSettings,
  accessLevel,
  defaultAccessLevel,
  accessDisabled,
  accessPending,
  isFrontendActive,
  isVoiceMode,
  isStreaming,
  interactionDisabled = false,
  interruptDisabled = interactionDisabled || isFrontendActive,
  statusNotice,
  canCaptureDesktopScreenshot,
  isCapturingDesktopScreenshot,
  modelOverride,
  planningMode,
  canUsePlanningMode,
  memoryOff,
  onMemoryChange,
  editingMode,
  canUseEditingMode,
  currentChatId,
  dictationEnabled,
  hasUploadingAttachments,
  speechListening,
  speechSupported,
  speechState,
  readSpeechBands,
  sendDisabled,
  onAccessLevelChange,
  onControlParamsChange,
  onModelOverrideChange,
  onTogglePlanningMode,
  onEditingModeChange,
  onAddReference,
  onOpenCamera,
  spaceDocument,
  currentAgentKey,
  isMainChatRunning,
  selectedSkillIds,
  kbaseCatalog,
  selectedKbases,
  onSelectKbases,
  lockedSkillIds,
  onSelectSkills,
  onSelectSkill,
  enabledConnectors = [],
}) => {
  const { t } = useI18n();
  const {
    captureDesktopScreenshot,
    openFilePicker,
    interruptCurrentRun,
    toggleSpeechInput,
    handleSend,
  } = useComposerContext();
  const attachmentActionsDisabled =
    interactionDisabled || isFrontendActive || isVoiceMode || isStreaming;
  // streaming 时允许通过 + 菜单上传附件，仅在前端工具激活或语音模式下禁用
  const addMenuDisabled =
    interactionDisabled || isFrontendActive || isVoiceMode;

  const controlRowRef = useRef<HTMLDivElement>(null);
  const [compact, setCompact] = useState(false);

  const updateCompact = useCallback(() => {
    if (controlRowRef.current) {
      setCompact(controlRowRef.current.clientWidth < 500);
    }
  }, []);

  useEffect(() => {
    const el = controlRowRef.current;
    if (!el) return;
    updateCompact();
    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(() => updateCompact());
      observer.observe(el);
      return () => observer.disconnect();
    }
    window.addEventListener("resize", updateCompact);
    return () => window.removeEventListener("resize", updateCompact);
  }, [updateCompact]);

  const isCopilot = useMemo(
    () =>
      typeof window !== "undefined" &&
      window.location.pathname.startsWith("/copilot"),
    [],
  );
  const mobile = isMobilePath(typeof window === "undefined" ? undefined : window.location?.pathname);
  // 移动端没有 hover，不挂 tooltip。
  const withTooltip = (title: React.ReactNode, node: React.ReactElement) =>
    mobile ? node : <ComposerTooltip title={title}>{node}</ComposerTooltip>;

  const [connectorPickerOpen, setConnectorPickerOpen] = useState(false);
  const [connectorPickerSession, setConnectorPickerSession] = useState(0);
  const [connectorSearch, setConnectorSearch] = useState("");
  // Desktop 的侧栏与 Composer 分处宿主和 guest 两个文档，切换对话的点击
  // 不会进入 guest，antd Popover 收不到 outside-click；而会话切换一开始
  // composer 就整体进入不可用，这里同时收起，避免浮层跨会话残留。
  useEffect(() => {
    if (interactionDisabled) {
      setConnectorPickerOpen(false);
    }
  }, [interactionDisabled]);
  // 目录、堆叠与搜索都按原 chat/agent 请求，切换后旧浮层没有意义。
  useEffect(() => {
    setConnectorPickerOpen(false);
    setConnectorSearch("");
  }, [currentChatId, currentAgentKey]);
  // 堆叠只取前几个已启用连接器，索引用于绝对定位的层叠与展开顺序
  const connectorStackItems = enabledConnectors.slice(
    0,
    CONNECTOR_STACK_MAX_ICONS,
  );
  // 只有真正在采集时才是声纹；起停过渡态给 loading，避免“还没开始录就显示录音中”。
  const voiceRecording = speechListening
    && (speechState === undefined || speechState === "listening" || speechState === "fallback");
  const voiceBusy = speechListening && !voiceRecording;
  const voiceButtonStateClass = speechListening ? VOICE_BUTTON_ACTIVE_CLASS : "";
  // 截屏入口位于 “+” 菜单的一级动作区，这里只负责说明当前的禁用原因
  const screenshotDisabledReason = isFrontendActive
    ? t("composer.actions.screenshotDisabled.frontendActive")
    : isVoiceMode
      ? t("composer.actions.screenshotDisabled.voiceMode")
      : isStreaming
        ? t("composer.actions.screenshotDisabled.streaming")
        : isCapturingDesktopScreenshot
          ? t("composer.actions.screenshotCapturing")
          : undefined;

  // 运行中这颗按钮代表“把当前文本/附件引导给正在跑的 Run”，走 direct steer，
  // 与输入框的 Enter 一致；空闲时仍是普通发送，交给 handleSend 自己路由。
  const renderSendButton = (directSteer: boolean) =>
    withTooltip(
      <span>
        {directSteer ? t("composer.steer.submit") : t("composer.actions.send")}{" "}
        <code className={PLAN_TOGGLE_SHORTCUT_CLASS}>Enter</code>
      </span>,
      <UiButton
        className={SEND_BUTTON_CLASS}
        id={presentationClasses("send-btn")}
        variant="primary"
        size="sm"
        iconOnly
        disabled={sendDisabled}
        onClick={() => (directSteer ? handleSend(true) : handleSend())}
        aria-label={
          directSteer ? t("composer.steer.submit") : t("composer.actions.send")
        }
      >
        <ComposerSendIcon />
      </UiButton>,
    );

  // 运行中同样保留语音输入：听写只写草稿，不发起 Run；语音通话模式下不展示。
  const voiceInputButton =
    dictationEnabled && speechSupported && !isVoiceMode
      ? withTooltip(
          isFrontendActive
            ? t("composer.actions.voiceInputDisabled.frontendActive")
            : speechListening
              ? t("composer.actions.stopVoiceInput")
              : t("composer.actions.voiceInputTooltip"),
          <UiButton
            className={`${VOICE_BUTTON_BASE_CLASS} ${voiceButtonStateClass}`}
            variant="secondary"
            size="sm"
            iconOnly
            disabled={interactionDisabled || isFrontendActive}
            onClick={toggleSpeechInput}
            aria-pressed={speechListening}
            aria-label={
              speechListening
                ? t("composer.actions.stopVoiceInput")
                : t("composer.actions.voiceInput")
            }
          >
            {voiceRecording ? (
              <ComposerVoiceWaveform readBands={readSpeechBands} />
            ) : voiceBusy ? (
              <MaterialIcon name="progress_activity" className="tw:animate-ui-spin" />
            ) : (
              <SkinVisual slot="chat.voice">
                <MaterialIcon name="mic" />
              </SkinVisual>
            )}
          </UiButton>,
        )
      : null;

  const handleConnectorTriggerClick = () => {
    if (!mobile) return;
    if (connectorPickerOpen) {
      setConnectorPickerOpen(false);
      return;
    }
    setConnectorPickerSession(session => session + 1);
    setConnectorPickerOpen(true);
  };
  const connectorPickerContent = (
    <div
      className={
        mobile
          ? presentationClasses("composer-connector-picker-sheet-content")
          : undefined
      }
      style={
        mobile
          ? undefined
          : {
              width: "max-content",
              minWidth: 240,
              maxWidth: "min(520px, calc(100vw - 24px))",
            }
      }
      onClick={(event) => event.stopPropagation()}
    >
      <AgentConnectorPicker
        key={mobile ? connectorPickerSession : undefined}
        agentKey={currentAgentKey || ""}
        search={connectorSearch}
        onSearchChange={setConnectorSearch}
        disabled={addMenuDisabled}
      />
    </div>
  );
  // 头像不再各自带原生 title：与按钮级 tooltip 会同时弹出，详情在选择器里看。
  const connectorTooltip = `${t("composer.connectors.tooltip")} · ${t("composer.connectors.enabledCount", { count: enabledConnectors.length })}`;
  const connectorStackButton = (
    <button
      type="button"
      className={presentationClasses("composer-connector-stack-btn")}
      // 数量与序号交给 CSS 计算堆叠/展开偏移，展开只改 transform 不占布局
      style={{
        "--connector-avatar-count": connectorStackItems.length,
      } as React.CSSProperties}
      data-expanded={connectorPickerOpen ? "true" : undefined}
      disabled={interactionDisabled}
      aria-label={t("composer.addMenu.section.connectors")}
      aria-haspopup={mobile ? "dialog" : "menu"}
      aria-expanded={connectorPickerOpen}
      onClick={handleConnectorTriggerClick}
    >
      <span className={presentationClasses("composer-connector-avatar-stack")}>
        {connectorStackItems.map((connector, index) => (
          <span
            key={connector.id}
            className={presentationClasses("composer-connector-avatar-item")}
            data-unavailable={connector.availability?.state === "unavailable" || undefined}
            style={{
              "--connector-avatar-index": index,
            } as React.CSSProperties}
          >
            <ConnectorIcon item={connector} size={16} />
          </span>
        ))}
      </span>
    </button>
  );
  return (
    <Flex vertical className={presentationClasses("composer-actions tw:w-full")}>
      {isCopilot && !renderSettings && (
        <Flex gap={4} style={{ overflow: "auto" }}>
          <ControlsForm
            disabled={interactionDisabled || isFrontendActive || isStreaming}
            onChange={onControlParamsChange}
          />
        </Flex>
      )}
      <div ref={controlRowRef} className={COMPOSER_CONTROL_ROW_CLASS}>
        <div className={COMPOSER_PLUS_WRAP_CLASS}>
          {statusNotice ?? (renderSettings ? null : (
            <>
              <AddMenuTrigger
                interactionConfig={interactionConfig}
                disabled={addMenuDisabled}
                loading={hasUploadingAttachments}
                currentChatId={currentChatId}
                currentAgentKey={currentAgentKey}
                planningMode={planningMode}
                editingMode={editingMode}
                canUsePlanningMode={canUsePlanningMode}
                canUseEditingMode={canUseEditingMode}
                isMainChatRunning={isMainChatRunning}
                canCaptureDesktopScreenshot={canCaptureDesktopScreenshot}
                isCapturingDesktopScreenshot={isCapturingDesktopScreenshot}
                kbaseCatalog={kbaseCatalog}
                selectedKbases={selectedKbases}
                onSelectKbases={onSelectKbases}
                selectedSkillIds={selectedSkillIds}
                lockedSkillIds={lockedSkillIds}
                onSelectSkills={onSelectSkills}
                onOpenFilePicker={openFilePicker}
                onOpenCamera={onOpenCamera}
                spaceDocument={spaceDocument}
                onCaptureScreenshot={() => void captureDesktopScreenshot()}
                screenshotDisabledReason={screenshotDisabledReason}
                onAddReference={onAddReference}
                onTogglePlanningMode={onTogglePlanningMode}
                onEditingModeChange={onEditingModeChange}
                onSelectSkill={onSelectSkill}
              />
              {planningMode && canUsePlanningMode && (
                <Tooltip
                  title={
                    <Flex align="center" vertical style={{ fontSize: 12 }}>
                      <div>{t("composer.tooltip.createPlan")}</div>
                      <div>
                        <code className={PLAN_TOGGLE_SHORTCUT_CLASS}>
                          Shift + Tab
                        </code>{" "}
                        {t("composer.tooltip.planShortcut")}
                      </div>
                    </Flex>
                  }
                >
                  <UiButton
                    className={CONTEXT_TOGGLE_BUTTON_CLASS}
                    variant="ghost"
                    size="sm"
                    disabled={interactionDisabled}
                    onClick={onTogglePlanningMode}
                  >
                    <MaterialIcon
                      name="checklist"
                      className={CONTEXT_TOGGLE_ICON_CLASS}
                    />
                    <MaterialIcon
                      name="close"
                      className={CONTEXT_TOGGLE_CLOSE_ICON_CLASS}
                    />
                    {!compact && (
                      <span className={CONTEXT_TOGGLE_LABEL_CLASS}>
                        {t("composer.actions.plan")}
                      </span>
                    )}
                  </UiButton>
                </Tooltip>
              )}
              {enabledConnectors.length > 0 && (
                mobile ? (
                  <>
                    {connectorStackButton}
                    <BottomSheet
                      open={connectorPickerOpen}
                      onClose={() => setConnectorPickerOpen(false)}
                      ariaLabel={t("composer.addMenu.section.connectors")}
                      getContainer=".layout-mobile"
                      rootClassName={presentationClasses(
                        "composer-connector-picker-sheet",
                      )}
                    >
                      {connectorPickerContent}
                    </BottomSheet>
                  </>
                ) : (
                  <ComposerTooltip
                    title={connectorTooltip}
                    suppressed={connectorPickerOpen}
                  >
                    <span className="tw:inline-flex tw:flex-none">
                      <Popover
                        open={connectorPickerOpen}
                        onOpenChange={setConnectorPickerOpen}
                        trigger={["click"]}
                        placement="topLeft"
                        arrow={false}
                        destroyOnHidden
                        classNames={{
                          root: presentationClasses(
                            "composer-connector-picker-popover",
                          ),
                        }}
                        content={connectorPickerContent}
                      >
                        {connectorStackButton}
                      </Popover>
                    </span>
                  </ComposerTooltip>
                )
              )}
              {onMemoryChange && <Tooltip title={t("composer.memory.hint")}>
                <UiButton variant={memoryOff ? "secondary" : "ghost"} size="sm"
                  aria-label={t("composer.memory.off")} aria-pressed={!!memoryOff}
                  disabled={interactionDisabled || isStreaming || isVoiceMode}
                  onClick={() => onMemoryChange(!memoryOff)}>
                  <MaterialIcon name={memoryOff ? "pause_circle" : "psychology"} />
                  {memoryOff && !compact && <span>{t("composer.memory.off")}</span>}
                </UiButton>
              </Tooltip>}
              {editingMode && canUseEditingMode ? (
                <Tooltip title={t("composer.editingMode.tooltip")}>
                  <UiButton
                    className={CONTEXT_TOGGLE_BUTTON_CLASS}
                    variant="ghost"
                    size="sm"
                    disabled={attachmentActionsDisabled}
                    onClick={() => onEditingModeChange(false)}
                  >
                    <MaterialIcon
                      name="edit_square"
                      className={CONTEXT_TOGGLE_ICON_CLASS}
                    />
                    <MaterialIcon
                      name="close"
                      className={CONTEXT_TOGGLE_CLOSE_ICON_CLASS}
                    />
                    {!compact && (
                      <span className={CONTEXT_TOGGLE_LABEL_CLASS}>
                        {t("composer.editingMode.label")}
                      </span>
                    )}
                  </UiButton>
                </Tooltip>
              ) : null}
              {!isCopilot && (
                <ControlsForm
                  disabled={
                    interactionDisabled || isFrontendActive || isStreaming
                  }
                  onChange={onControlParamsChange}
                />
              )}
            </>
          ))}
        </div>
        {isStreaming ? (
          <>
            {renderSettings ? renderSettings(compact, true) : (
              <QuerySettingsControls
                interactionConfig={interactionConfig}
                accessLevel={accessLevel}
                defaultAccessLevel={defaultAccessLevel}
                accessDisabled={accessDisabled}
                accessPending={accessPending}
                disabled={true}
                compact={compact}
                modelOverride={modelOverride}
                onAccessLevelChange={onAccessLevelChange}
                onModelOverrideChange={onModelOverrideChange}
              />
            )}
            {voiceInputButton}
            {/* 发送与中断互斥占用同一个位置：真能引导时才换成发送按钮，否则保留
                中断按钮。sendDisabled 在运行中已经包含了“存在可引导内容”这一条件。 */}
            {!sendDisabled && !isVoiceMode ? (
              renderSendButton(true)
            ) : (
              withTooltip(
                t("composer.actions.interrupt"),
                <UiButton
                  className={INTERRUPT_BUTTON_CLASS}
                  id="interrupt-btn"
                  variant="ghost"
                  color="danger"
                  size="sm"
                  iconOnly
                  disabled={interruptDisabled}
                  onClick={() => void interruptCurrentRun()}
                  aria-label={t("composer.actions.interrupt")}
                >
                  <SkinVisual slot="chat.stop" size={28}>
                    <MaterialIcon name="stop_circle" style={{ fontSize: 28 }} />
                  </SkinVisual>
                </UiButton>,
              )
            )}
          </>
        ) : !isVoiceMode ? (
          <>
            {renderSettings ? renderSettings(compact, interactionDisabled || isFrontendActive) : (
              <QuerySettingsControls
                interactionConfig={interactionConfig}
                accessLevel={accessLevel}
                defaultAccessLevel={defaultAccessLevel}
                accessDisabled={accessDisabled}
                accessPending={accessPending}
                disabled={interactionDisabled || isFrontendActive}
                compact={compact}
                modelOverride={modelOverride}
                onAccessLevelChange={onAccessLevelChange}
                onModelOverrideChange={onModelOverrideChange}
              />
            )}
            {voiceInputButton}
            {renderSendButton(false)}
          </>
        ) : null}
      </div>
    </Flex>
  );
};

const ComposerActionsWithConnectors: React.FC<
  ComposerActionsProps & { currentAgentKey: string }
> = (props) => {
  const connectorSelection = useAgentConnectors(props.currentAgentKey);
  const connectorCatalog = useConnectorPickerCatalog(
    props.currentAgentKey,
    connectorSelection.catalogRevision,
  );

  const enabledConnectors = useMemo(() => {
    if (!connectorSelection.data?.connectorIds?.length) return [];
    const selectedSet = new Set(connectorSelection.data.connectorIds);
    // 与弹出列表共用内置沉底规则，再截取最多三个已启用图标。
    return orderConnectorsBuiltinLast(connectorCatalog.items.filter(item => selectedSet.has(item.id)));
  }, [
    connectorSelection.data?.connectorIds,
    connectorCatalog.items,
  ]);

  return (
    <ComposerActionsPure {...props} enabledConnectors={enabledConnectors} />
  );
};
