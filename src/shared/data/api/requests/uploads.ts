import { linkRequest, linkIdentities, parseRemoteIdentity } from "../linkIdentity";
import { chatAliasToResourceKey } from "../resources/urls";
import { t } from "@/shared/i18n";
import {
  isObjectRecord,
  createRequestId,
  requestJson,
} from "@/shared/data/api/http";
import type {
  UploadFileParams,
} from "@/shared/data/api/dto/resources";
import type {
  ApiResponse,
} from "@/shared/data/api/dto/common";
import {
  dataEndpoints,
} from "@/shared/data/api/endpoints";

export function extractUploadReferences(data: unknown): unknown[] {
  if (Array.isArray(data)) {
    return data.filter((item) => item != null);
  }

  if (isObjectRecord(data) && Array.isArray(data.references)) {
    return data.references.filter((item) => item != null);
  }

  if (isObjectRecord(data) && isObjectRecord(data.upload)) {
    const upload = data.upload;
    const reference = {
      id: typeof upload.id === "string" ? upload.id : undefined,
      type: typeof upload.type === "string" ? upload.type : undefined,
      name: typeof upload.name === "string" ? upload.name : undefined,
      path: typeof upload.path === "string" ? upload.path : undefined,
      mimeType:
        typeof upload.mimeType === "string" ? upload.mimeType : undefined,
      sizeBytes:
        typeof upload.sizeBytes === "number" ? upload.sizeBytes : undefined,
      url: typeof upload.url === "string" ? upload.url : undefined,
      sha256: typeof upload.sha256 === "string" ? upload.sha256 : undefined,
    };
    return [reference];
  }

  return [];
}

function getUploadFilename(params: UploadFileParams): string {
  const inferredFileName =
    typeof File !== "undefined" &&
    params.file instanceof File &&
    typeof params.file.name === "string" &&
    params.file.name.trim()
      ? params.file.name.trim()
      : "";

  return params.filename || inferredFileName || "upload.bin";
}

export function extractUploadChatId(data: unknown): string {
  return isObjectRecord(data) && typeof data.chatId === "string"
    ? data.chatId.trim()
    : "";
}

export async function uploadFile(
  params: UploadFileParams,
): Promise<ApiResponse> {
  const filename = getUploadFilename(params);
  const requestId = String(
    params.requestId || createRequestId("upload"),
  ).trim();
  const { targetDeviceId } = linkRequest({ chatId: params.chatId, agentKey: params.agentKey });
  const owner = params.chatId?.trim() || "";
  const chatId = parseRemoteIdentity(owner)?.id ?? owner;
  if (chatId.startsWith("~")) throw new Error(t("attachments.error.noFileRef"));
  const formData = new FormData();
  formData.append("requestId", requestId);
  if (chatId) {
    formData.append("chatId", chatId);
  }
  if (typeof params.sha256 === "string" && params.sha256.trim()) {
    formData.append("sha256", params.sha256.trim());
  }
  formData.append("file", params.file, filename);

  const query = targetDeviceId ? `?targetDeviceId=${targetDeviceId}` : "";
  const response = await requestJson(dataEndpoints.upload.path + query, {
    method: "POST",
    body: formData,
    signal: params.signal,
    jsonContentType: false,
  });
  const data = response.data;
  const saved = extractUploadChatId(data);
  const refs = extractUploadReferences(data);
  const validReference = (ref: unknown) => {
    if (!isObjectRecord(ref) || typeof ref.id !== "string" || !ref.id.trim() ||
        ref.name !== filename || typeof ref.url !== "string") return false;
    if (ref.url.startsWith("@chat/")) {
      const dir = ref.url.slice(0, ref.url.lastIndexOf("/") + 1);
      return !!chatAliasToResourceKey(ref.url) && ref.url === dir + filename &&
        (dir === "@chat/" || /^@chat\/references\/(?:[a-f0-9]{12}|u-[a-f0-9]{32})\/$/.test(dir));
    }
    if (targetDeviceId || !ref.url.startsWith("/api/resource?file=")) return false;
    const key = new URLSearchParams(ref.url.split("?")[1]).get("file");
    return key === saved + "/" + encodeURIComponent(filename);
  };
  if (!isObjectRecord(data) || (data.targetDeviceId ?? "") !== (targetDeviceId ?? "") ||
      !saved || saved.startsWith("~") || (chatId && saved !== chatId) ||
      (data.requestId != null && data.requestId !== requestId) ||
      !refs.length || !refs.every(validReference)) {
    throw new Error(t("attachments.error.noFileRef"));
  }
  return targetDeviceId ? { ...response, data: linkIdentities(data, targetDeviceId) } : response;
}
