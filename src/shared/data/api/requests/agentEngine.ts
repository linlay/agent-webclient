import { requestJson } from "@/shared/data/api/http";
import { dataEndpoints } from "@/shared/data/api/endpoints";
import type {
  AuthStatus,
  EngineDirectory,
  ConfigPreview,
  ConfigUpdate,
  PreparedSession,
  SessionPrepare,
} from "@/shared/data/api/dto/agentEngine";

export function getEngineDirectory(signal?: AbortSignal) {
  return requestJson<EngineDirectory>(dataEndpoints.agentEngines.path, { signal, cache: "no-store" });
}

// Authentication failures belong to the engine profile, not to the platform
// access-token refresh flow. Retrying a mutating login request is unsafe.
const engineAuth = { retryUnauthorized: false, suppressAuthRedirect: true };
export function prepareEngineSession(input: SessionPrepare, signal?: AbortSignal) {
  return requestJson<PreparedSession>(dataEndpoints.engineSessionPrepare.path, {
    method: "POST",
    body: JSON.stringify(input),
    signal,
    ...engineAuth,
  });
}
export function getEngineSessionConfig(chatId: string, signal?: AbortSignal) {
  return requestJson<PreparedSession>(
    `${dataEndpoints.engineSessionSnapshot.path}?chatId=${encodeURIComponent(chatId)}`,
    { signal, cache: "no-store", ...engineAuth },
  );
}
export function configureEngineSession(input: ConfigUpdate, signal?: AbortSignal) {
  return requestJson<PreparedSession>(dataEndpoints.engineSessionConfig.path, {
    method: "PUT",
    body: JSON.stringify(input),
    signal,
    ...engineAuth,
  });
}
export function getEngineAuthStatus(engineId: string, signal?: AbortSignal) {
  return requestJson<AuthStatus>(`${dataEndpoints.engineAuthStatus.path}?engineId=${encodeURIComponent(engineId)}`, {
    signal,
    cache: "no-store",
    ...engineAuth,
  });
}
export function startEngineAuth(engineId: string, methodId: string) {
  return requestJson<AuthStatus>(dataEndpoints.engineAuthStart.path, {
    method: "POST",
    body: JSON.stringify({ engineId, methodId }),
    ...engineAuth,
  });
}
export function cancelEngineAuth(authOperationId: string) {
  return requestJson<{ cancelled: boolean }>(dataEndpoints.engineAuthCancel.path, {
    method: "POST",
    body: JSON.stringify({ authOperationId }),
    ...engineAuth,
  });
}

export function previewEngineConfig(agentKey: string, refresh: boolean, signal?: AbortSignal) {
  const endpoint = refresh ? dataEndpoints.engineConfigRefresh : dataEndpoints.engineConfigPreview;
  return requestJson<ConfigPreview>(`${endpoint.path}?agentKey=${encodeURIComponent(agentKey)}`, {
    method: endpoint.method,
    signal,
    cache: "no-store",
    ...engineAuth,
  });
}
