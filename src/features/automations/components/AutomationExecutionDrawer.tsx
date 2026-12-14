import { effectiveAgentIcon } from "@/shared/icons/agentAppearance";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Drawer, Popover, Spin, Tabs, Tooltip } from "antd";
import type { Agent } from "@/features/agents/lib/agentState";
import type {
  AutomationExecutionDetailResponse,
  AutomationExecutionResponse,
  ChatDetailResponse,
} from "@/shared/data";
import {
  getAutomationExecution,
  getChat,
} from "@/shared/data";
import {
  buildChatReplayProjection,
  type ChatReplayProjection,
} from "@/features/conversation/lib/chatReplayProjection";
import {
  automationExecutionDateTimeLabel,
  automationExecutionDurationLabel,
} from "@/features/automations/lib/executionView";
import { ConversationPreview } from "@/features/conversation/components/ConversationPreview";
import { conversationPreviewDataFromReplay } from "@/features/conversation/lib/conversationPreviewData";
import { useOpenTarget } from "@/features/surfaces/hooks/useOpenTarget";
import type { MarkdownContentProps } from "@/features/viewers/components/MarkdownContent";
import { TimelineAttachmentView } from "@/features/timeline/components/TimelineAttachmentView";
import { AgentIcon } from "@/shared/icons/agent";
import { MarkdownContent } from "@/features/viewers/components/MarkdownContent";
import { MaterialIcon, type MaterialIconName } from "@/shared/ui/MaterialIcon";
import { UiButton } from "@/shared/ui/UiButton";
import { copyText } from "@/shared/utils/copy";
import { useI18n } from "@/shared/i18n";
import { useAppMessage } from "@/shared/ui/useAppMessage";
import styles from "./AutomationExecutionDrawer.module.css";

const renderAppMarkdown = (props: MarkdownContentProps) => <MarkdownContent {...props} />;

const STATUS_ICON: Record<
  AutomationExecutionResponse["status"],
  MaterialIconName
> = {
  running: "progress_activity",
  success: "check",
  failed: "error",
  canceled: "stop_circle",
};

interface PanelState<T> {
  data: T | null;
  loading: boolean;
  error: string;
}

interface ChatSnapshot {
  chat: ChatDetailResponse;
  projection: ChatReplayProjection;
}

function initialPanelState<T>(): PanelState<T> {
  return { data: null, loading: false, error: "" };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export interface AutomationExecutionDrawerProps {
  execution: AutomationExecutionResponse | null;
  agents: Agent[];

  refreshRevision?: number;
  returnFocusRef?: React.RefObject<HTMLElement | null>;
  onClose: () => void;
  /** 移动端：支持右滑关闭。 */
  mobile?: boolean;
}

export const AutomationExecutionDrawer: React.FC<
  AutomationExecutionDrawerProps
> = ({
  execution,
  agents,

  refreshRevision = 0,
  returnFocusRef,
  onClose,
  mobile = false,
}) => {
  const { locale, t } = useI18n();
  const message = useAppMessage();
  const openTarget = useOpenTarget();
  const [activeTab, setActiveTab] = useState("execution");
  const [detailState, setDetailState] = useState<
    PanelState<AutomationExecutionDetailResponse>
  >(initialPanelState);
  const [chatState, setChatState] = useState<PanelState<ChatSnapshot>>(
    initialPanelState,
  );
  const swipeStartRef = useRef<{ x: number; y: number; tracking: boolean } | null>(null);
  const viewerEpochRef = useRef(0);
  const detailRequestRef = useRef(0);
  const chatRequestRef = useRef(0);
  const executionRef = useRef(execution);
  const refreshRevisionRef = useRef(refreshRevision);
  executionRef.current = execution;

  const isCurrent = useCallback((executionId: string, epoch: number) => {
    return (
      viewerEpochRef.current === epoch &&
      executionRef.current?.id === executionId
    );
  }, []);

  const loadChatSnapshot = useCallback(
    async (
      chatId: string,
      executionId: string,
      epoch: number,
      reset: boolean,
    ) => {
      const normalizedChatId = String(chatId || "").trim();
      if (!normalizedChatId) {
        if (isCurrent(executionId, epoch)) {
          setChatState(initialPanelState());
        }
        return;
      }
      const request = ++chatRequestRef.current;
      setChatState((current) => ({
        data: reset ? null : current.data,
        loading: true,
        error: "",
      }));
      try {
        const response = await getChat(normalizedChatId, false);
        if (
          request !== chatRequestRef.current ||
          !isCurrent(executionId, epoch)
        ) {
          return;
        }
        setChatState({
          data: {
            chat: response.data,
            projection: buildChatReplayProjection(
              normalizedChatId,
              response.data,
            ),
          },
          loading: false,
          error: "",
        });
      } catch (error) {
        if (
          request !== chatRequestRef.current ||
          !isCurrent(executionId, epoch)
        ) {
          return;
        }
        setChatState((current) => ({
          data: reset ? null : current.data,
          loading: false,
          error: errorMessage(error),
        }));
      }
    },
    [isCurrent],
  );

  const loadExecutionDetail = useCallback(
    async (
      item: AutomationExecutionResponse,
      epoch: number,
      reset: boolean,
    ) => {
      const request = ++detailRequestRef.current;
      setDetailState((current) => ({
        data: reset ? null : current.data,
        loading: true,
        error: "",
      }));
      try {
        const response = await getAutomationExecution({ executionId: item.id });
        if (
          request !== detailRequestRef.current ||
          !isCurrent(item.id, epoch)
        ) {
          return;
        }
        setDetailState({ data: response.data, loading: false, error: "" });

        const detailChatId = String(response.data.chatId || "").trim();
        const initialChatId = String(item.chatId || "").trim();
        if (detailChatId && detailChatId !== initialChatId) {
          void loadChatSnapshot(detailChatId, item.id, epoch, true);
        }
      } catch (error) {
        if (
          request !== detailRequestRef.current ||
          !isCurrent(item.id, epoch)
        ) {
          return;
        }
        setDetailState((current) => ({
          data: reset ? null : current.data,
          loading: false,
          error: errorMessage(error),
        }));
      }
    },
    [isCurrent, loadChatSnapshot],
  );

  useEffect(() => {
    const epoch = ++viewerEpochRef.current;
    detailRequestRef.current += 1;
    chatRequestRef.current += 1;
    setActiveTab("execution");
    setDetailState(initialPanelState());
    setChatState(initialPanelState());
    if (!execution) return;

    void loadExecutionDetail(execution, epoch, true);
    const chatId = String(execution.chatId || "").trim();
    if (chatId) {
      void loadChatSnapshot(chatId, execution.id, epoch, true);
    }
  }, [execution?.id, loadChatSnapshot, loadExecutionDetail]);

  useEffect(() => {
    if (refreshRevisionRef.current === refreshRevision) return;
    refreshRevisionRef.current = refreshRevision;
    const item = executionRef.current;
    if (!item) return;
    const epoch = viewerEpochRef.current;
    void loadExecutionDetail(item, epoch, false);
    const chatId = String(
      detailState.data?.chatId || item.chatId || "",
    ).trim();
    if (chatId) {
      void loadChatSnapshot(chatId, item.id, epoch, false);
    }
  }, [detailState.data?.chatId, loadChatSnapshot, loadExecutionDetail, refreshRevision]);

  useEffect(
    () => () => {
      viewerEpochRef.current += 1;
      detailRequestRef.current += 1;
      chatRequestRef.current += 1;
    },
    [],
  );

  const visible = detailState.data || execution;
  const chatId = String(
    detailState.data?.chatId || execution?.chatId || "",
  ).trim();

  const agentKey = String(
    detailState.data?.agentKey ||
      execution?.agentKey ||
      chatState.data?.chat.agentKey ||
      chatState.data?.chat.firstAgentKey ||
      "",
  ).trim();
  const agent = agents.find((item) => item.key === agentKey);
  const teamChat = agent?.mode === "TEAM";
  const workerName = (String(agent?.name || chatState.data?.chat.firstAgentName || agentKey || "--"));
  const workerIcon = effectiveAgentIcon(agent?.icon, agent?.mode);
  const workerType = ("agent");

  const copy = useCallback(
    async (value: string) => {
      await copyText(value);
      message.success(t("automationHistory.message.copied"));
    },
    [message, t],
  );

  const renderPanelError = (error: string, onRetry: () => void) => (
    <div className={styles.panelError} role="alert">
      <MaterialIcon name="error" />
      <span>{error}</span>
      <UiButton
        size="sm"
        variant="ghost"
        aria-label={t("automationHistory.action.reload")}
        onClick={onRetry}
      >
        <MaterialIcon name="refresh" />
        {t("automationHistory.action.reload")}
      </UiButton>
    </div>
  );

  const executionPanel = (
    <section className={styles.panel} aria-label={t("automationHistory.panel.execution")}>
      <div className={styles.panelScroll} aria-busy={detailState.loading}>
        {detailState.error
          ? renderPanelError(detailState.error, () => {
              if (execution) {
                void loadExecutionDetail(
                  execution,
                  viewerEpochRef.current,
                  !detailState.data,
                );
              }
            })
          : null}
        {detailState.loading && !detailState.data ? (
          <div className={styles.panelLoading} role="status">
            <Spin size="small" />
          </div>
        ) : detailState.data && visible ? (
          <div className={styles.resultContent}>
            {visible.error || visible.status === "canceled" ? (
              <div className={`${styles.panelError} ${visible.status === "canceled" ? styles.panelCanceled : ""}`} role={visible.status === "canceled" ? "status" : "alert"}>
                <MaterialIcon name={visible.status === "canceled" ? "stop_circle" : "error"} />
                <span>{visible.status === "canceled" ? t("automationHistory.result.canceled") : visible.error}</span>
              </div>
            ) : null}
            <div className={styles.resultMarkdown}>
              {detailState.data.resultContent ? (
                <MarkdownContent
                  content={detailState.data.resultContent}
                  chatId={chatId}
                  agentKey={agentKey}
                  teamChat={teamChat}
                />
              ) : (
                <div className={styles.emptyResult}>
                  {t("automationHistory.result.empty")}
                </div>
              )}
            </div>
          </div>
        ) : null}
        {detailState.loading && detailState.data ? (
          <span className={styles.refreshing} role="status">
            <Spin size="small" />
          </span>
        ) : null}
      </div>
    </section>
  );

  const chatPanel = (
    <section className={styles.panel} aria-label={t("automationHistory.panel.chat")}>
      <div className={styles.chatBody} aria-busy={chatState.loading}>
        {!chatId ? (
          <div className={styles.chatEmpty} role="status">
            {t("automationHistory.chat.noAssociation")}
          </div>
        ) : (
          <>
            {chatState.error
              ? renderPanelError(chatState.error, () => {
                  if (execution) {
                    void loadChatSnapshot(
                      chatId,
                      execution.id,
                      viewerEpochRef.current,
                      !chatState.data,
                    );
                  }
                })
              : null}
            {chatState.loading && !chatState.data ? (
              <div className={styles.panelLoading} role="status">
                <Spin size="small" />
              </div>
            ) : chatState.data ? (
              <ConversationPreview
                data={conversationPreviewDataFromReplay(chatState.data.chat, chatState.data.projection)}
                agents={agents}
                agentKey={agentKey}
                teamChat={teamChat}
                openTarget={openTarget} copyText={copyText}
                getChatHref={(chat) => `/?${new URLSearchParams({ chatId: chat.chatId })}`}
                onCopyResult={(success, text) => success
                  ? message.success(text ?? t("timeline.toolPill.copy.copied"))
                  : message.error(text ?? t("timeline.toolPill.copy.failed"))}
                renderMarkdown={renderAppMarkdown}
                renderAttachment={(attachment, options) => <TimelineAttachmentView
                  attachment={attachment}
                  surfaceContext={{ chatId: chatState.data!.chat.chatId, agentKey, teamChat }}
                  options={options} openTarget={openTarget} />}
              />
            ) : null}
            {chatState.loading && chatState.data ? (
              <span className={styles.refreshing} role="status">
                <Spin size="small" />
              </span>
            ) : null}
          </>
        )}
      </div>
    </section>
  );

  const executionDetails = visible ? (
    <div className={styles.detailsContent}>
      <span data-agent-identity="" className={styles.workerIdentity}>
        <AgentIcon
          icon={workerIcon}
          type={workerType}
          props={{
            icon: { width: 18, height: 18 },
            avatar: { size: 18 },
          }}
        />
        <span>{workerName}</span>
      </span>
      <div className={styles.detailsTime}>
        {automationExecutionDateTimeLabel(visible, locale)}
        <span aria-hidden="true"> · </span>
        {automationExecutionDurationLabel(visible.durationMs)}
      </div>
      <dl className={styles.resultMeta}>
        <div>
          <dt>{t("automationHistory.field.finishReason")}</dt>
          <dd>{visible.finishReason || "--"}</dd>
        </div>
        <div>
          <dt>{t("automationHistory.field.executionId")}</dt>
          <dd>
            <button
              type="button"
              aria-label={t("automationHistory.action.copyExecutionId")}
              onClick={() => void copy(visible.id)}
            >
              <span>{visible.id}</span>
              <MaterialIcon name="content_copy" />
            </button>
          </dd>
        </div>
        {visible.runId ? (
          <div>
            <dt>{t("automationHistory.field.runId")}</dt>
            <dd>
              <button
                type="button"
                aria-label={t("automationHistory.action.copyRunId")}
                onClick={() => void copy(visible.runId || "")}
              >
                <span>{visible.runId}</span>
                <MaterialIcon name="content_copy" />
              </button>
            </dd>
          </div>
        ) : null}
      </dl>
      {detailState.data?.queryContent ? (
        <div className={styles.queryContent}>
          <h4>{t("automationHistory.result.queryContent")}</h4>
          <pre>{detailState.data.queryContent}</pre>
        </div>
      ) : null}
    </div>
  ) : null;

  const title = visible ? (
    <div className={styles.drawerTitle}>
      <strong className={styles.drawerName}>{visible.automationName || visible.automationId}</strong>
      <div className={styles.drawerMeta}>
        <span className={`${styles.status} ${styles[visible.status]}`}>
          <MaterialIcon name={STATUS_ICON[visible.status]} />
          {t(`automationHistory.status.${visible.status}`)}
        </span>
        <span>{automationExecutionDateTimeLabel(visible, locale)}</span>
        <span aria-hidden="true">·</span>
        <span>{automationExecutionDurationLabel(visible.durationMs)}</span>
      </div>
    </div>
  ) : null;

  const handleSwipePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!mobile || event.pointerType === "mouse") return;
    const target = event.target as HTMLElement | null;
    if (
      target?.closest(
        "input, textarea, select, [contenteditable='true'], [data-swipe-ignore]",
      )
    ) {
      swipeStartRef.current = null;
      return;
    }
    swipeStartRef.current = { x: event.clientX, y: event.clientY, tracking: true };
  };
  const handleSwipePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const start = swipeStartRef.current;
    if (!start?.tracking) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 14) {
      start.tracking = false;
      return;
    }
    if (dx >= 64 && dx > Math.abs(dy) * 1.2) {
      start.tracking = false;
      swipeStartRef.current = null;
      onClose();
    }
  };
  const clearSwipe = () => {
    swipeStartRef.current = null;
  };

  return (
    <Drawer
      open={Boolean(execution)}
      title={title}
      placement="right"
      width="min(1180px, calc(100vw - 24px))"
      rootClassName={styles.drawer}
      keyboard
      destroyOnHidden
      closable={{ placement: "end", closeIcon: <MaterialIcon name="close" /> }}
      onClose={onClose}
      afterOpenChange={(open) => {
        if (!open) {
          window.requestAnimationFrame(() => returnFocusRef?.current?.focus());
        }
      }}
    >
      <div
        className={styles.swipeCloseSurface}
        onPointerDown={mobile ? handleSwipePointerDown : undefined}
        onPointerMove={mobile ? handleSwipePointerMove : undefined}
        onPointerUp={mobile ? clearSwipe : undefined}
        onPointerCancel={mobile ? clearSwipe : undefined}
      >
      <Tabs
        className={styles.tabs}
        activeKey={activeTab}
        onChange={setActiveTab}
        tabBarExtraContent={
          <div className={styles.tabActions}>
            {activeTab === "execution" && detailState.data?.resultContent ? (
              <Tooltip title={t("automationHistory.action.copyResult")}>
                <UiButton
                  size="sm"
                  variant="ghost"
                  iconOnly
                  className="ui-icon-hover-24"
                  aria-label={t("automationHistory.action.copyResult")}
                  onClick={() => void copy(detailState.data?.resultContent || "")}
                >
                  <MaterialIcon name="content_copy" />
                </UiButton>
              </Tooltip>
            ) : null}
            <Popover
              key={execution?.id || "closed"}
              trigger="click"
              placement="bottomRight"
              content={executionDetails}
              title={t("automationHistory.result.details")}
            >
              <UiButton
                size="sm"
                variant="ghost"
                iconOnly
                className="ui-icon-hover-24"
                aria-label={t("automationHistory.result.details")}
                title={t("automationHistory.result.details")}
              >
                <MaterialIcon name="info" />
              </UiButton>
            </Popover>
          </div>
        }
        items={[
          {
            key: "execution",
            label: t("automationHistory.tab.execution"),
            children: executionPanel,
          },
          {
            key: "chat",
            label: t("automationHistory.tab.chat"),
            children: chatPanel,
          },
        ]}
      />
      </div>
    </Drawer>
  );
};
