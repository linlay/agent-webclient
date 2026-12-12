import { useState } from "react";
import {
  createRequestId,
  getChat,
  type AccessLevelUpdateParams,
  type AccessLevelUpdateResponse,
  type ApiResponse,
  type QueryAccessLevel,
} from "@/shared/data";
import type { TranslateParams } from "@/shared/i18n";
import type { RunOwner } from "@/shared/data/runOwner";
import { useRunTransport } from "@/features/transport/hooks/useRealtimeTransport";
import { resolveRunAccessLevel, type RunAccessLevelSnapshot } from "@/features/runs/lib/accessLevel";

type SetAccessLevel = (value: QueryAccessLevel) => void;
type Translate = (key: string, params?: TranslateParams) => string;
type RuntimeAccessMessageApi = {
  warning: (content: string) => unknown;
  error: (content: string) => unknown;
};

interface ApplyRuntimeAccessLevelChangeOptions {
  previousAccessLevel: QueryAccessLevel;
  nextAccessLevel: QueryAccessLevel;
  chatId: string;
  activeRunId: string;
  activeRunOwner: RunOwner | null;
  isRunActive: boolean;
  setAccessLevel: SetAccessLevel;
  onConfirmed: (snapshot: RunAccessLevelSnapshot, committed?: boolean) => void;
  messageApi: RuntimeAccessMessageApi;
  t: Translate;
  requestIdFactory?: () => string;
  updateAccessLevel: (
    params: AccessLevelUpdateParams,
  ) => Promise<ApiResponse<AccessLevelUpdateResponse>>;
}

function formatRejectedMessage(
  t: Translate,
  response: ApiResponse<AccessLevelUpdateResponse>,
): string {
  const detail = String(response.data?.detail || response.msg || "").trim();
  if (!detail) {
    return t("composer.accessLevel.rejected");
  }
  return t("composer.accessLevel.rejectedWithDetail", { detail });
}

function formatFailedMessage(t: Translate, error: unknown): string {
  const detail = error instanceof Error ? String(error.message || "").trim() : "";
  if (!detail) {
    return t("composer.accessLevel.failed");
  }
  return t("composer.accessLevel.failedWithDetail", { detail });
}

export async function applyRuntimeAccessLevelChange({
  previousAccessLevel,
  nextAccessLevel,
  activeRunId,
  activeRunOwner,
  isRunActive,
  setAccessLevel,
  chatId,
  onConfirmed,
  messageApi,
  t,
  requestIdFactory = () => createRequestId("access"),
  updateAccessLevel,
}: ApplyRuntimeAccessLevelChangeOptions): Promise<boolean> {
  if (!isRunActive) {
    setAccessLevel(nextAccessLevel);
    return true;
  }
  if (!chatId || !activeRunId || !activeRunOwner) return false;
  if (nextAccessLevel === previousAccessLevel) return true;

  try {
    const response = await updateAccessLevel({
      requestId: requestIdFactory(), chatId, runId: activeRunId,
      owner: activeRunOwner, accessLevel: nextAccessLevel, reason: "user toggled permission",
    });
    const ack = response.data;
    if (ack?.accepted === false) {
      void messageApi.warning(formatRejectedMessage(t, response));
      return false;
    }
    if (response.code !== 0 || ack?.accepted !== true || ack.runId !== activeRunId ||
        !Number.isSafeInteger(ack.version) || ack.version < 1 ||
        (ack.accessLevel !== "ask_for_approval" && ack.accessLevel !== "auto_approve" && ack.accessLevel !== "full_access")) {
      throw new Error(t("composer.accessLevel.invalidReceipt"));
    }
    onConfirmed({ runId: ack.runId, accessLevel: ack.accessLevel, version: ack.version }, true);
    return true;
  } catch (error) {
    // A lost reply can follow a committed update. Reconcile without replaying the mutation.
    try {
      const { data } = await getChat(chatId);
      if (data?.activeRun?.runId === activeRunId) {
        const snapshot = resolveRunAccessLevel({ chatId, runId: activeRunId, activeRun: data.activeRun, events: [] });
        if (snapshot) {
          const committed = snapshot.accessLevel === nextAccessLevel;
          onConfirmed(snapshot, committed);
          if (committed) return true;
        }
      }
    } catch { /* The live event stream can still confirm the state. */ }
    void messageApi.error(formatFailedMessage(t, error));
    return false;
  }
}

interface UseRuntimeAccessLevelInput extends Omit<ApplyRuntimeAccessLevelChangeOptions,
  "previousAccessLevel" | "nextAccessLevel" | "requestIdFactory" | "updateAccessLevel"> {
  scope: string;
  accessLevel: QueryAccessLevel;
}

export function useRuntimeAccessLevel({ scope, accessLevel, ...options }: UseRuntimeAccessLevelInput) {
  const runs = useRunTransport();
  const [pending, setPending] = useState<{ key: string } | null>(null);
  const key = JSON.stringify([scope, options.chatId, options.activeRunId]);
  const change = async (nextAccessLevel: QueryAccessLevel) => {
    if (pending?.key === key) return false;
    const request = { key };
    if (options.isRunActive) setPending(request);
    try {
      return await applyRuntimeAccessLevelChange({
        ...options, previousAccessLevel: accessLevel, nextAccessLevel, updateAccessLevel: runs.updateAccessLevel,
      });
    } finally {
      if (options.isRunActive) setPending(current => current === request ? null : current);
    }
  };
  return { change, pending: pending?.key === key };
}
