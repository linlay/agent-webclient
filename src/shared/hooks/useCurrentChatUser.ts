import { useEffect, useState } from "react";
import type { AgentWebclientUserInfo } from "@/shared/contracts/generated/agentWebclientBridge";
import { isGatewayBackendMode } from "@/shared/config/backendMode";
import { getGatewaySession } from "@/shared/data/auth/gatewaySession";
import { hasDesktopHostBridge } from "@/shared/data/desktop/desktopHostBridge";
import {
  requestDesktopUserInfo,
  subscribeDesktopUserInfo,
} from "@/shared/data/desktop/desktopUserInfo";
import { isAppMode } from "@/shared/utils/routing";

function readGatewayUserInfo(): AgentWebclientUserInfo | null {
  if (!isGatewayBackendMode()) return null;
  const user = getGatewaySession()?.user;
  if (!user) return null;
  const sub = user.subject.trim();
  if (!sub) return null;
  const name = user.name.trim();
  return { sub, ...(name ? { name } : {}) };
}

/**
 * Current user display identity for chat UI attribution. There is no fallback:
 * callers must render no attribution when the identity is unavailable.
 */
export function useCurrentChatUser(): AgentWebclientUserInfo | null {
  const [userInfo, setUserInfo] = useState<AgentWebclientUserInfo | null>(() =>
    readGatewayUserInfo(),
  );

  useEffect(() => {
    if (isGatewayBackendMode()) {
      setUserInfo(readGatewayUserInfo());
      return;
    }
    if (!isAppMode() || !hasDesktopHostBridge()) {
      setUserInfo(null);
      return;
    }
    let cancelled = false;
    let receivedUpdate = false;
    const unsubscribe = subscribeDesktopUserInfo((next) => {
      receivedUpdate = true;
      if (!cancelled) {
        setUserInfo(next);
      }
    });
    void requestDesktopUserInfo().then((next) => {
      if (!cancelled && !receivedUpdate) {
        setUserInfo(next);
      }
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  return userInfo;
}