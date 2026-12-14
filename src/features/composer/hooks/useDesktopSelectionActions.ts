import { useCallback } from "react";
import type { MessageInstance } from "antd/es/message/interface";
import { useAppState } from "@/app/state/AppContext";
import { useOpenTarget } from "@/features/surfaces/hooks/useOpenTarget";
import { useRunTransport } from "@/features/transport/hooks/useRealtimeTransport";
import type { QueryModelOverride } from "@/shared/data";
import { createRequestId } from "@/shared/data";
import { resolveRunOwner } from "@/features/runs/lib/runOwner";
import { toRunOwner } from "@/shared/data/runOwner";
import { useI18n } from "@/shared/i18n";
import { useDesktopSelectionActionHandler } from "@/shared/data/desktop/desktopContextMenu";
import { selectedTextAnchorRects } from "@/shared/data/desktop/selectedTextAnchors";
import { isDesktopAppMode } from "@/shared/utils/routing";
import { formatPlatformErrorForDisplay } from "@/shared/data/errors/platformError";
import { useOptionalBTW } from "@/features/btw/components/BtwProvider";
import type { SelectedTextFragment } from "@/features/selection/lib/selectedTextReference";
import {
  cancelSelectedTextTransfer,
  DESKTOP_SELECTION_BTW_TARGET,
  stageSelectedTextTransfer,
} from "@/features/selection/lib/selectionTransfer";

export function useDesktopSelectionActions(input: {
  enabled: boolean;
  addMainFragment: (fragment: SelectedTextFragment) => boolean;
  model: QueryModelOverride;
  messageApi: MessageInstance;
}) {
  const { enabled, addMainFragment, model, messageApi } = input;
  const state = useAppState();
  const { t } = useI18n();
  const runs = useRunTransport();
  const openTarget = useOpenTarget();
  const desktopMode = isDesktopAppMode();
  const btw = useOptionalBTW();

  const handleAction = useCallback(async ({
    action,
    fragment,
  }: {
    action: "add-to-chat" | "more-details" | "ask-in-side-chat";
    fragment: SelectedTextFragment;
  }) => {
    if (!enabled || (action === "more-details" && !desktopMode)) {
      return { ok: false, code: "surface_not_ready" as const };
    }
    if (action === "add-to-chat") {
      addMainFragment(fragment);
      // 当前页面有选区锚点时会打开批注，由批注框在挂载时接管焦点。
      // 跨窗口传入、无法显示原文批注的引用仍聚焦主输入框。
      if (!selectedTextAnchorRects(fragment.reference.id).length) {
        window.dispatchEvent(new CustomEvent("agent:focus-composer"));
      }
      return { ok: true } as const;
    }

    const chatId = String(state.chatId || "").trim();
    if (!chatId) {
      void messageApi.warning(t("selection.action.chatRequired"));
      return { ok: false, code: "chat_required" as const };
    }

    if (action === "ask-in-side-chat") {
      if (!desktopMode) {
        if (!btw?.openBTW({ parentChatId: chatId, model, accessLevel: "ask_for_approval" })) {
          void messageApi.error(t("selection.action.failed"));
          return { ok: false, code: "surface_not_ready" as const };
        }
        return btw.addDraftSelection(chatId, fragment)
          ? { ok: true } as const
          : { ok: false, code: "surface_not_ready" as const };
      }
      const transfer = stageSelectedTextTransfer({
        targetId: DESKTOP_SELECTION_BTW_TARGET,
        chatId,
        fragment,
      });
      if (!transfer) {
        return { ok: false, code: "surface_not_ready" as const };
      }
      const opened = openTarget({
        version: 1,
        kind: "btw",
        chatId,
        instanceId: DESKTOP_SELECTION_BTW_TARGET,
        selectionTransferTarget: DESKTOP_SELECTION_BTW_TARGET,
        title: t("selection.sideChat.title"),
      });
      if (!opened) {
        cancelSelectedTextTransfer(transfer.transferId);
        return { ok: false, code: "surface_not_ready" as const };
      }
      if (!await transfer.delivered) {
        return { ok: false, code: "surface_not_ready" as const };
      }
      return { ok: true } as const;
    }

    const owner = resolveRunOwner({
      chatId,
      chats: state.chats,
      fallbackOwner: toRunOwner({
        agentKey: state.chatAgentById.get(chatId) || state.currentRunAgentKey,
      }),
    });
    if (!owner) {
      void messageApi.error(t("selection.action.failed"));
      return { ok: false, code: "surface_not_ready" as const };
    }

    const requestId = createRequestId("selection_explain");
    try {
      const execution = runs.startBtw({
        requestId,
        chatId,
        message: t("selection.explain.prompt"),
        accessLevel: "ask_for_approval",
        model,
        references: [{ ...fragment.reference, annotationIndex: 1 }],
        stream: true,
        owner,
        transportPurpose: "selection-explain",
        onEvent: () => undefined,
      });
      const identity = await execution.identity;
      return {
        ok: true,
        handoff: {
          chatId: identity.chatId || chatId,
          runId: identity.runId,
        },
      } as const;
    } catch (cause) {
      const display = formatPlatformErrorForDisplay(cause);
      void messageApi.error(display.message);
      return { ok: false, code: "run_start_failed" as const };
    }
  }, [
    addMainFragment,
    btw,
    desktopMode,
    enabled,
    messageApi,
    model,
    openTarget,
    runs,
    state.chatAgentById,
    state.chatId,
    state.chats,
    state.currentRunAgentKey,
    t,
  ]);

  // Browser clicks use the same action handler directly; only a Desktop guest
  // registers it with the host bridge.
  useDesktopSelectionActionHandler(desktopMode && enabled ? handleAction : null);
  return { handleAction };
}
