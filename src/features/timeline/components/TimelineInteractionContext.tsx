import { copyWebText } from "@/shared/utils/webClipboard";
import React, { createContext, useContext } from "react";
import type { TimelineAttachment, TimelineNode, TimelineSource } from "@/features/timeline/lib/timelineState";
import type { OpenTargetIntent } from "@/features/surfaces/lib/openTarget";
import type { ContentSegment, ContentViewBinding } from "@/shared/contracts/contentSegments";
import type { MarkdownContentProps } from "@/features/viewers/components/MarkdownContent";
import type { DesktopContextMenuTargetDescriptor } from "@/shared/data/desktop/desktopContextMenu";
import type { RunActivityAppearance } from "../lib/runActivityAppearance";
import type { EventDetailLevel } from "@/shared/data/eventDetailLevel";

export interface TimelineInteractionValue {
  activityAppearance?: RunActivityAppearance;
  /**
   * 生效过程档位。simple 下 TimelineRow 把节点图标行内放进各块头部（不再占图标列），
   * 展开体因此天然从正文左边缘开始；未注入时按 detailed 的图标列渲染。
   */
  detailLevel?: EventDetailLevel;
  /** Agent directory used by inline identity lines (sender avatars). */
  agents?: readonly import("@/features/agents/lib/agentState").Agent[];
  conversationActive?: boolean;
  copyText?: (text: string) => Promise<void>;
  getRunStatus?: (node: TimelineNode) => import("../lib/imageGenerationDisplay").ImageGenerationRuntime;
  getChatHref?: (chat: import("../lib/timelineState").RelatedChat) => string;
  onCopyResult?: (success: boolean, message?: string) => void;
  openChat?: (chat: import("../lib/timelineState").RelatedChat) => void;
  /** Ends a root-Run wait early with a blank steer; resolves false when not accepted. */
  continueWait?: (runId: string) => Promise<boolean>;
  readOnly?: boolean;
  surfaceContext?: {
    chatId: string;
    agentKey?: string;
    teamChat?: boolean;
  };
  setExpanded?: (nodeId: string, expanded: boolean) => void;
  capturedAt?: number;
  openSource?: (source: TimelineSource, node?: TimelineNode) => void;
  openTarget?: (target: OpenTargetIntent) => void;
  renderToolView?: (view: NonNullable<TimelineNode["view"]>, chatId: string, error: string | undefined, payloadRaw: string, node?: { id: string; runId?: string }) => React.ReactNode;
  renderToolOutput?: (output: NonNullable<TimelineNode["toolOutput"]>) => React.ReactNode;
  /** Renders a Markdown VIEW block after the platform bound it to a snapshot. */
  renderContentView?: (segment: ContentSegment, chatId: string, binding: ContentViewBinding, runId?: string, sourceId?: string) => React.ReactNode;
  renderMarkdown?: (props: MarkdownContentProps) => React.ReactNode;
  /** Interactive ask card; metadata lets the header render before the body loads. */
  renderMailAsk?: (mailId: string, metadata?: import("@/shared/data/api/dto/mailbox").MailMetadata) => React.ReactNode;
  vision?: Pick<typeof import("@/shared/data"), "getAbsoluteResourceBlob" | "getResourceBlob"> & {
    resolveWorkspaceFileIntent: typeof import("@/features/surfaces/lib/openTarget").resolveWorkspaceFileIntent;
    warning: (text: string) => void;
  };
  renderAttachment?: (attachment: TimelineAttachment, options: {
    displayMode?: "auto" | "file" | "preview";
    subtitle?: string;
    skillIcon?: string;
    spaceOrdinal?: number;
    /** Preserve the generated artifact identity for the host image tile. */
    generatedImage?: import("../lib/imageGenerationDisplay").GeneratedImage;
  }) => React.ReactNode;
  registerContextMenuTarget?: (element: Element, descriptor: DesktopContextMenuTargetDescriptor) => () => void;
}

const TimelineInteractionContext =
  createContext<TimelineInteractionValue | null>(null);

export const TimelineInteractionProvider =
  TimelineInteractionContext.Provider;

export function useTimelineInteraction(): TimelineInteractionValue | null {
  return useContext(TimelineInteractionContext);
}

export function useTimelineContextMenuTarget<T extends Element>(
  descriptor: DesktopContextMenuTargetDescriptor,
): React.RefCallback<T> {
  const register = useTimelineInteraction()?.registerContextMenuTarget;
  const cleanup = React.useRef<(() => void) | null>(null);
  // The callback ref owns registration and cleanup, including unmount (null).
  // Effect cleanup also runs during StrictMode replay without reattaching refs.
  return React.useCallback((element: T | null) => {
    cleanup.current?.();
    cleanup.current = element && register ? register(element, descriptor) : null;
  }, [descriptor, register]);
}

export function useTimelineCopy(): (text: string) => Promise<void> {
  return useTimelineInteraction()?.copyText ?? copyWebText;
}
