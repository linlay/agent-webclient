import { saveBlob, saveResponse, type SaveFileOutcome } from "@/shared/data/saveFile";
import {
  buildResourceUrl,
  getResourceRequestTarget,
} from "@/shared/data/api/resources/urls";
import {
  t,
} from "@/shared/i18n";
import {
  requestWithAuth,
  getErrorMessageFromText,
  ApiError,
} from "@/shared/data/api/http";
import type {
  AgentFileRequest,
  ResourceDocumentMetadataResponse,
  ResourceDocumentTextResponse,
} from "@/shared/data/api/dto/resources";
import {
  endpointQuery,
  withQuery,
} from "@/shared/data/api/queryParams";
import {
  dataEndpoints,
} from "@/shared/data/api/endpoints";
import {
  resolveConversationExportAssetOrigin,
  resolveConversationExportBrandId,
  CONVERSATION_EXPORT_TEMPLATE_PATH,
  MAX_CONVERSATION_TEMPLATE_BYTES,
  buildConversationHtmlBlob,
  conversationHtmlFilename,
} from "@/shared/data/conversationExport";

// Keep resource authentication and URL classification identical for reads and downloads.
async function requestResource(
  path: string,
  options: { signal?: AbortSignal; chatId?: string; teamChat?: boolean },
  fallbackMessage: string,
  action: "GET" | "HEAD" | "download" = "GET",
): Promise<Response> {
  const target = getResourceRequestTarget(
    path,
    options.chatId || "",
    fallbackMessage,
    { teamChat: options.teamChat },
  );
  const url = action === "download" && target.kind === "chat"
    ? target.fetchUrl + "&download=1"
    : target.fetchUrl;
  const response = await requestWithAuth(url, {
    method: action === "HEAD" ? "HEAD" : "GET",
    signal: options.signal,
    jsonContentType: false,
    authFailureSource: "download",
    includePlatformAuth: target.requiresPlatformAuth,
  });
  if (target.kind === "chat" && (response.status === 404 || response.status === 409)) {
    const message = response.status === 409
      ? t("contentViewer.error.attachmentChanged") : t("contentViewer.error.attachmentMissing");
    const body = action === "HEAD" ? "" : await response.text();
    const error = getErrorMessageFromText(body, message, response.status);
    throw new ApiError(message, { status: response.status, code: error.code, data: error.data, platformError: error.platformError });
  }
  return response;
}

async function requireResourceSuccess(
  response: Response,
  messageKey: "api.downloadFailedWithStatus" | "api.loadResourceTextFailedWithStatus",
): Promise<void> {
  if (response.ok) return;
  if (response.status === 413 || response.status === 429) {
    throw new ApiError(t(response.status === 413 ? "api.transferLimit" : "api.transferBusy"), { status: response.status });
  }
  const fallbackMessage = t(messageKey, { status: response.status });
  const rawText = await response.text();
  const error = getErrorMessageFromText(rawText, fallbackMessage, response.status);
  throw new ApiError(error.message, {
    status: response.status,
    code: error.code,
    data: error.data,
    platformError: error.platformError,
  });
}

export async function getResourceText(
  path: string,
  options: { signal?: AbortSignal; chatId?: string; teamChat?: boolean } = {},
): Promise<string> {
  const response = await requestResource(path, options, t("contentViewer.error.loadText"));

  await requireResourceSuccess(response, "api.loadResourceTextFailedWithStatus");
  return response.text();
}

const RESOURCE_DOCUMENT_KIND_HEADER = "X-Document-Kind";

const RESOURCE_DOCUMENT_REVISION_HEADER = "X-Document-Revision";

function resourceDocumentMetadata(response: Response): ResourceDocumentMetadataResponse {
  const rawKind = String(response.headers.get(RESOURCE_DOCUMENT_KIND_HEADER) || "").trim();
  const rawSize = String(response.headers.get("Content-Length") || "").trim();
  const sizeBytes = rawSize === "" ? Number.NaN : Number(rawSize);
  const allowedKinds = new Set([
    "document-html", "document-image", "document-markdown", "document-text",
    "document-code", "document-pdf", "document-office", "document-audio",
    "document-video", "document-archive", "document-binary",
  ]);
  return {
    revision: String(response.headers.get(RESOURCE_DOCUMENT_REVISION_HEADER) || "").trim(),
    mimeType: String(response.headers.get("Content-Type") || "").split(";", 1)[0].trim(),
    ...(Number.isFinite(sizeBytes) && sizeBytes >= 0 ? { sizeBytes } : {}),
    ...(allowedKinds.has(rawKind)
      ? { documentKind: rawKind as ResourceDocumentMetadataResponse["documentKind"] }
      : {}),
  };
}

export async function getResourceDocumentMetadata(
  path: string,
  options: { signal?: AbortSignal; chatId?: string; teamChat?: boolean } = {},
): Promise<ResourceDocumentMetadataResponse> {
  const response = await requestResource(path, options, t("contentViewer.error.loadText"), "HEAD");
  await requireResourceSuccess(response, "api.downloadFailedWithStatus");
  return resourceDocumentMetadata(response);
}

export async function getResourceDocumentText(
  path: string,
  options: { signal?: AbortSignal; chatId?: string; teamChat?: boolean } = {},
): Promise<ResourceDocumentTextResponse> {
  const response = await requestResource(path, options, t("contentViewer.error.loadText"));
  await requireResourceSuccess(response, "api.loadResourceTextFailedWithStatus");
  const metadata = resourceDocumentMetadata(response);
  return {
    content: await response.text(),
    ...metadata,
  };
}

export async function getResourceBlob(
  path: string,
  options: { signal?: AbortSignal; chatId?: string; teamChat?: boolean } = {},
): Promise<Blob> {
  const response = await requestResource(path, options, t("contentViewer.error.loadText"));
  await requireResourceSuccess(response, "api.downloadFailedWithStatus");
  return response.blob();
}

/** Reads a host absolute path through /api/resource (e.g. system temp or workspace files). */
export async function getAbsoluteResourceBlob(
  absPath: string,
  options: { chatId: string; signal?: AbortSignal },
): Promise<Blob> {
  const normalized = String(absPath || "").trim();
  const chatId = String(options.chatId || "").trim();
  if (
    !chatId ||
    !normalized ||
    normalized.includes("\0") ||
    !(normalized.startsWith("/") || /^[a-zA-Z]:[\\/]/.test(normalized))
  ) {
    throw new Error("invalid absolute resource path");
  }
  const response = await requestWithAuth(buildResourceUrl(normalized, chatId), {
    method: "GET",
    signal: options.signal,
    jsonContentType: false,
    authFailureSource: "download",
  });
  await requireResourceSuccess(response, "api.downloadFailedWithStatus");
  return response.blob();
}

/** Workspace binary content uses the file endpoint, never ChatScope resolution. */
export async function getAgentFileContentBlob(
  params: Pick<AgentFileRequest, "agentKey" | "path">,
  options: { signal?: AbortSignal } = {},
): Promise<Blob> {
  const query = endpointQuery(dataEndpoints.agentFileContent, params);
  const response = await requestWithAuth(withQuery(dataEndpoints.agentFileContent.path, query), {
    method: "GET",
    signal: options.signal,
    jsonContentType: false,
    authFailureSource: "download",
  });
  await requireResourceSuccess(response, "api.downloadFailedWithStatus");
  return response.blob();
}

export async function getChatRawJsonl(
  chatId: string,
  options: { signal?: AbortSignal } = {},
): Promise<string> {
  const query = endpointQuery(dataEndpoints.chatJsonl, { chatId });
  const response = await requestWithAuth(withQuery(dataEndpoints.chatJsonl.path, query), {
    method: "GET",
    signal: options.signal,
    jsonContentType: false,
  });

  await requireResourceSuccess(response, "api.loadResourceTextFailedWithStatus");

  return response.text();
}

export async function getChatLLMTraceRaw(
  file: string,
  options: { signal?: AbortSignal } = {},
): Promise<string> {
  const query = endpointQuery(dataEndpoints.chatLlmTrace, { file });
  const response = await requestWithAuth(withQuery(dataEndpoints.chatLlmTrace.path, query), {
    method: "GET",
    signal: options.signal,
    jsonContentType: false,
  });

  await requireResourceSuccess(response, "api.loadResourceTextFailedWithStatus");

  return response.text();
}

export async function downloadResource(
  path: string,
  options: { filename?: string; signal?: AbortSignal; chatId?: string; teamChat?: boolean } = {},
): Promise<SaveFileOutcome> {
  const response = await requestResource(path, options, t("contentViewer.error.download"), "download");

  await requireResourceSuccess(response, "api.downloadFailedWithStatus");

  const filename =
    String(options.filename || "").trim()
    || filenameFromContentDisposition(response.headers?.get("Content-Disposition") ?? null)
    || "download";
  return saveResponse(response, { filename, signal: options.signal });
}

function filenameFromContentDisposition(value: string | null): string {
  const header = String(value || "");
  const utf8Match = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim());
    } catch {
      return utf8Match[1].trim();
    }
  }
  const quotedMatch = /filename="([^"]+)"/i.exec(header);
  if (quotedMatch?.[1]) return quotedMatch[1].trim();
  const plainMatch = /filename=([^;]+)/i.exec(header);
  return plainMatch?.[1] ? plainMatch[1].trim() : "";
}

export async function downloadChatExport(chatId: string): Promise<SaveFileOutcome> {
  const path = `${dataEndpoints.chatExport.path}?chatId=${encodeURIComponent(chatId)}`;
  const response = await requestWithAuth(path, {
    method: "GET",
    jsonContentType: false,
    authFailureSource: "download",
  });
  await requireResourceSuccess(response, "api.downloadFailedWithStatus");
  const filename =
    filenameFromContentDisposition(response.headers.get("Content-Disposition"))
    || `${chatId || "chat"}.md`;
  return saveResponse(response, { filename });
}

export async function downloadConversationHtmlExport(
  chatId: string,
): Promise<SaveFileOutcome> {
  const normalizedChatId = chatId.trim();
  if (!normalizedChatId) throw new Error("chat_id_required");

  const assetOrigin = resolveConversationExportAssetOrigin();
  const brandId = resolveConversationExportBrandId();
  const abort = new AbortController();
  try {
    const [snapshotResponse, templateResponse] = await Promise.all([
      requestWithAuth(
        `${dataEndpoints.chatExport.path}?chatId=${encodeURIComponent(normalizedChatId)}&format=snapshot`,
        {
          method: "GET",
          signal: abort.signal,
          jsonContentType: false,
          authFailureSource: "download",
          headers: { Accept: "application/json" },
        },
      ),
      fetch(new URL(CONVERSATION_EXPORT_TEMPLATE_PATH, assetOrigin).toString(), {
        method: "GET",
        credentials: "omit",
        signal: abort.signal,
        redirect: "error",
        cache: "no-store",
        headers: { Accept: "text/html" },
      }),
    ]);

    if (!snapshotResponse.ok) {
      const rawText = await snapshotResponse.text();
      const fallbackMessage = t("api.downloadFailedWithStatus", {
        status: snapshotResponse.status,
      });
      const error = getErrorMessageFromText(
        rawText,
        fallbackMessage,
        snapshotResponse.status,
      );
      throw new ApiError(error.message, {
        status: snapshotResponse.status,
        code: error.code,
        data: error.data,
        platformError: error.platformError,
      });
    }
    if (!templateResponse.ok) {
      throw new Error(`conversation_export_template_unavailable: status=${templateResponse.status}`);
    }

    const snapshotContentType = snapshotResponse.headers
      .get("Content-Type")
      ?.split(";", 1)[0]
      ?.trim()
      .toLowerCase();
    if (snapshotContentType !== "application/json") {
      throw new Error("conversation_export_snapshot_unsupported");
    }
    const templateContentType = templateResponse.headers
      .get("Content-Type")
      ?.split(";", 1)[0]
      ?.trim()
      .toLowerCase();
    if (templateContentType !== "text/html") {
      throw new Error("conversation_export_template_invalid");
    }

    const rawLimit = snapshotResponse.headers.get("X-Conversation-Export-Max-Bytes");
    if (!rawLimit || !/^[1-9]\d*$/u.test(rawLimit) || !Number.isSafeInteger(Number(rawLimit))) {
      await Promise.allSettled([snapshotResponse.body?.cancel(), templateResponse.body?.cancel()]);
      throw new Error("conversation_export_limit_invalid");
    }
    const [snapshot, templateBlob] = await Promise.all([
      readConversationExportBody(snapshotResponse, Number(rawLimit)),
      readConversationExportBody(templateResponse, MAX_CONVERSATION_TEMPLATE_BYTES),
    ]);
    const template = await templateBlob.text();
    const html = buildConversationHtmlBlob({ template, snapshot, assetOrigin, brandId });
    const filename =
      conversationHtmlFilename(
        filenameFromContentDisposition(snapshotResponse.headers.get("Content-Disposition")),
        normalizedChatId,
      );
    return saveBlob(html, { filename });
  } catch (error) {
    if (error instanceof RangeError) throw new Error(t("api.conversationExportResourceExhausted"));
    throw error;
  } finally {
    abort.abort();
  }
}

// The HTTP reader owns the single size boundary; HTML assembly does not repeat it.
async function readConversationExportBody(response: Response, limit: number): Promise<Blob> {
  const rawLength = response.headers.get("Content-Length");
  const declared = rawLength === null ? undefined : Number(rawLength);
  const reader = response.body?.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let total = 0;
  try {
    if (rawLength !== null && (!/^(?:0|[1-9]\d*)$/u.test(rawLength) || !Number.isSafeInteger(declared))) {
      throw new Error("conversation_export_response_invalid");
    }
    if (declared !== undefined && declared > limit) throw new Error(`conversation_export_too_large: limit=${limit}`);
    if (!reader) throw new Error("conversation_export_response_invalid");
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) throw new Error(`conversation_export_too_large: limit=${limit}`);
      chunks.push(value);
    }
    if (declared !== undefined && total !== declared) throw new Error("conversation_export_response_invalid");
    return new Blob(chunks);
  } catch (error) {
    await reader?.cancel().catch(() => undefined);
    throw error;
  } finally {
    reader?.releaseLock();
  }
}

export function buildAdminSkillFileDownloadUrl(id: string, path: string): string {
  const query = endpointQuery(dataEndpoints.adminSkillFileDownload, { id, path });
  return withQuery(dataEndpoints.adminSkillFileDownload.path, query);
}

export function buildAdminSkillDownloadUrl(id: string): string {
  const query = endpointQuery(dataEndpoints.adminSkillDownload, { id });
  return withQuery(dataEndpoints.adminSkillDownload.path, query);
}

async function readAdminSkillDownload(path: string, fallbackFilename: string, signal?: AbortSignal): Promise<SaveFileOutcome> {
  const response = await requestWithAuth(path, {
    method: "GET",
    signal,
    jsonContentType: false,
  });
  await requireResourceSuccess(response, "api.downloadFailedWithStatus");
  const filename = filenameFromContentDisposition(response.headers.get("Content-Disposition")) || fallbackFilename;
  return saveResponse(response, { filename, signal });
}

export async function downloadAdminSkillFile(
  id: string,
  path: string,
  options: { signal?: AbortSignal } = {},
): Promise<SaveFileOutcome> {
  const filename = path.split("/").filter(Boolean).at(-1) || "skill-file";
  return readAdminSkillDownload(buildAdminSkillFileDownloadUrl(id, path), filename, options.signal);
}

export async function downloadAdminSkill(
  id: string,
  options: { signal?: AbortSignal } = {},
): Promise<SaveFileOutcome> {
  return readAdminSkillDownload(buildAdminSkillDownloadUrl(id), `${id || "skill"}.zip`, options.signal);
}

export async function fetchAdminSkillIcon(
  url: string,
  options: { signal?: AbortSignal } = {},
): Promise<Blob> {
  const path = url.trim();
  if (!/^\/api\/admin\/skills\/file\/download(?:[?#]|$)/.test(path)) {
    throw new ApiError("skill icon URL is invalid");
  }
  return fetchSkillIcon(path, options);
}

export async function fetchSkillIcon(
  url: string,
  options: { signal?: AbortSignal } = {},
): Promise<Blob> {
  const path = url.trim();
  if (path.includes("#") || ![dataEndpoints.agentSkillIcon.path, dataEndpoints.skillPackageIcon.path, dataEndpoints.adminSkillFileDownload.path].includes(path.split("?", 1)[0])) {
    throw new ApiError("skill icon URL is invalid");
  }
  const response = await requestWithAuth(path, {
    method: "GET",
    signal: options.signal,
    jsonContentType: false,
  });
  await requireResourceSuccess(response, "api.downloadFailedWithStatus");
  const contentType = String(response.headers.get("Content-Type") || "").toLowerCase();
  if (!contentType.startsWith("image/")) {
    throw new ApiError("skill icon response is not an image", { status: response.status });
  }
  return response.blob();
}

export async function fetchConnectorIcon(
  url: string,
  options: { signal?: AbortSignal } = {},
): Promise<Blob> {
  const path = url.trim();
  if (path.split("?", 1)[0] !== dataEndpoints.connectorIcon.path || path.includes("#")) {
    throw new ApiError("connector icon URL is invalid");
  }
  const response = await requestWithAuth(path, {
    method: dataEndpoints.connectorIcon.method,
    signal: options.signal,
    jsonContentType: false,
  });
  await requireResourceSuccess(response, "api.downloadFailedWithStatus");
  const contentType = String(response.headers.get("Content-Type") || "").split(";", 1)[0].trim().toLowerCase();
  if (!["image/png", "image/svg+xml"].includes(contentType)) {
    throw new ApiError("connector icon response is not a supported image", { status: response.status });
  }
  return response.blob();
}

export async function fetchAdminSkillFileBlob(
  id: string,
  path: string,
  options: { signal?: AbortSignal } = {},
): Promise<Blob> {
  const response = await requestWithAuth(buildAdminSkillFileDownloadUrl(id, path), {
    method: "GET",
    signal: options.signal,
    jsonContentType: false,
  });
  await requireResourceSuccess(response, "api.downloadFailedWithStatus");
  return response.blob();
}
