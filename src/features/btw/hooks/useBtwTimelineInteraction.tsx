import { copyText } from "@/shared/utils/copy";
import { getAbsoluteResourceBlob, getResourceBlob } from "@/shared/data";
import { resolveWorkspaceFileIntent } from "@/features/surfaces/lib/openTarget";
import { useAppMessage } from "@/shared/ui/useAppMessage";
import { useI18n } from "@/shared/i18n";
import React, { useMemo } from "react";
import { useOptionalAppContext } from "@/app/state/AppContext";
import { TimelineAttachmentView } from "@/features/timeline/components/TimelineAttachmentView";
import { useOpenTarget } from "@/features/surfaces/hooks/useOpenTarget";
import { ToolOutputTerminal } from "@/features/terminal/components/ToolOutputTerminal";
import { type TimelineInteractionValue } from "@/features/timeline/components/TimelineInteractionContext";
import { ViewEmbed } from "@/features/timeline/components/ViewEmbed";
import type {
  TimelineNode,
  TimelineSource,
} from "@/features/timeline/lib/timelineState";
import { MarkdownContent } from "@/features/viewers/components/MarkdownContent";
import { registerDesktopContextMenuTarget } from "@/shared/data/desktop/desktopContextMenu";
import type { BTWSessionState } from "@/features/btw/lib/btwTypes";

interface UseBtwTimelineInteractionOptions {
  parentChatId: string;
  session: BTWSessionState | null;
  running: boolean;
  onPatchTimelineNode: (node: TimelineNode) => void;
  onOpenSource?: (source: TimelineSource, node?: TimelineNode) => void;
}

export function useBtwTimelineInteraction({
  parentChatId,
  session,
  running,
  onPatchTimelineNode,
  onOpenSource,
}: UseBtwTimelineInteractionOptions): TimelineInteractionValue {
  const appContext = useOptionalAppContext();
  const openTarget = useOpenTarget();
  const message = useAppMessage();
  const { t } = useI18n();
  const timelineNodes = session?.projection.timelineNodes;
  const agentKey = String(session?.agentKey || "").trim();
  const btwId = String(session?.btwId || "").trim();
  const themeMode = appContext?.state.themeMode || "light";

  return useMemo<TimelineInteractionValue>(() => {
    const surfaceContext = {
      chatId: parentChatId,
      ...(agentKey ? { agentKey } : {}),
    };

    return {
      conversationActive: running,
      copyText,
      getChatHref: (chat) => `/?${new URLSearchParams({ chatId: chat.chatId })}`,
      onCopyResult: (success, text) => success
        ? message.success(text ?? t("timeline.toolPill.copy.copied"))
        : message.error(text ?? t("timeline.toolPill.copy.failed")),
      readOnly: false,
      registerContextMenuTarget: registerDesktopContextMenuTarget,
      surfaceContext,
      setExpanded: (nodeId, expanded) => {
        const node = timelineNodes?.get(nodeId);
        if (node) onPatchTimelineNode({ ...node, expanded });
      },
      openTarget,
      renderToolView: (view, chatId, error, payloadRaw) => (
        <ViewEmbed allowSidebar
          chatId={chatId}
          view={view}
          viewError={error}
          payloadRaw={payloadRaw}
        />
      ),
      renderToolOutput: (output) => (
        <ToolOutputTerminal output={output} themeMode={themeMode} />
      ),
      renderContentView: (segment, chatId, binding, runId) => (
        <ViewEmbed allowSidebar
          chatId={chatId}
          view={binding.view}
          viewError={binding.viewError}
          payloadRaw={segment.payloadRaw || "{}"}
          rawData={segment.payloadRaw}
          runId={runId}
        />
      ),
      renderMarkdown: (props) => <MarkdownContent {...props} />,
      vision: { getAbsoluteResourceBlob, getResourceBlob, resolveWorkspaceFileIntent, warning: text => message.warning(text) },
      renderAttachment: (attachment, options) => (
        <TimelineAttachmentView
          attachment={attachment}
          surfaceContext={surfaceContext}
          options={options} openTarget={openTarget}
        />
      ),
      openSource: (source, node) => {
        if (onOpenSource) {
          onOpenSource(source, node);
          return;
        }
        const publishId = String(node?.sourcePublishId || "").trim();
        if (!publishId) return;
        openTarget({
          version: 1,
          kind: "source",
          chatId: parentChatId,
          ...(btwId ? { btwId } : {}),
          publishId,
          sourceId: source.id,
          source,
          title: source.title || source.name,
        });
      },
    };
  }, [
    agentKey,
    btwId,
    onOpenSource,
    onPatchTimelineNode,
    message,
    t,
    openTarget,
    parentChatId,
    running,
    themeMode,
    timelineNodes,
  ]);
}
