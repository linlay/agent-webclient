import type { DocumentPreviewCapabilities, DocumentPreviewRequest, DocumentPreviewResponse } from "@/shared/data/api/dto/resources";
import { dataEndpoints } from "@/shared/data/api/endpoints";
import { t } from "@/shared/i18n";
import { ApiError, requestJson } from "@/shared/data/api/http";

export function getDocumentPreviewCapabilities(signal?: AbortSignal) {
  return requestJson<DocumentPreviewCapabilities>(dataEndpoints.documentPreviewCapabilities.path, { signal });
}

export async function prepareDocumentPreview(request: DocumentPreviewRequest, signal?: AbortSignal) {
  try {
    return await requestJson<DocumentPreviewResponse>(dataEndpoints.documentPreview.path, {
      method: "POST", body: JSON.stringify(request), signal,
    });
  } catch (error) {
    if (request.source.kind === "chat-resource" && error instanceof ApiError) {
      const code = (error.data as { code?: string } | null)?.code;
      if (error.status === 409 && code === "file_version_changed") error.message = t("contentViewer.error.attachmentChanged");
      if (error.status === 404) error.message = t("contentViewer.error.attachmentMissing");
    }
    throw error;
  }
}
