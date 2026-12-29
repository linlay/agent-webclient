import {
  downloadAdminSkill,
  downloadAdminSkillFile,
  downloadChatExport,
  downloadResource,
  fetchAdminSkillFileBlob,
  fetchAdminSkillIcon,
  getChatLLMTraceRaw,
  getChatRawJsonl,
  getResourceBlob,
  getResourceDocumentMetadata,
  getResourceDocumentText,
  getResourceText,
} from "@/shared/data/api/resources";
import { prepareDocumentPreview } from "@/shared/data/api/requests/documentPreview";
import { setAccessToken } from "@/shared/data/api/http";
import { configureI18nRuntime, getI18nRuntimeConfig } from "@/shared/i18n/runtime";


const originalI18n = getI18nRuntimeConfig();
beforeEach(() => { configureI18nRuntime({ locale: "en-US" }); });
afterEach(() => { configureI18nRuntime(originalI18n); });

const resourceOptions = { chatId: "chat-1" };
const resourceRequests: Array<[string, () => Promise<unknown>]> = [
  ["text", () => getResourceText("@chat/private.txt", resourceOptions)],
  ["document text", () => getResourceDocumentText("@chat/private.txt", resourceOptions)],
  ["blob", () => getResourceBlob("@chat/private.txt", resourceOptions)],
  ["raw JSONL", () => getChatRawJsonl("chat-1")],
  ["LLM trace", () => getChatLLMTraceRaw("trace.json")],
  ["download", () => downloadResource("@chat/private.txt", resourceOptions)],
  ["chat export", () => downloadChatExport("chat-1")],
  ["skill archive", () => downloadAdminSkill("skill-1")],
  ["skill file", () => downloadAdminSkillFile("skill-1", "SKILL.md")],
  ["skill icon", () => fetchAdminSkillIcon("/api/admin/skills/file/download?id=skill-1&path=icon.png")],
  ["skill blob", () => fetchAdminSkillFileBlob("skill-1", "SKILL.md")],
];

describe("resource response compatibility", () => {
  const originalFetch = globalThis.fetch;
  const fetchMock = jest.fn();

  beforeEach(() => {
    globalThis.fetch = fetchMock;
    fetchMock.mockReset();
    setAccessToken("resource-token");
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    setAccessToken("");
  });

  it("explains a version mismatch or missing Chat file for reads and HEAD", async () => {
    const path = "@chat/references/b7d41932fa08/report.pdf";
    fetchMock.mockResolvedValueOnce({ ok: false, status: 409,
      text: async () => JSON.stringify({ code: 409, data: { code: "file_version_changed" } }) });
    await expect(getResourceBlob(path, { chatId: "chat_1" })).rejects.toMatchObject({
      status: 409, message: "The attachment has changed. Select the file again.", data: { code: "file_version_changed" },
    });
    fetchMock.mockResolvedValueOnce({ ok: false, status: 404 });
    await expect(getResourceDocumentMetadata(path, { chatId: "chat_1" })).rejects.toMatchObject({
      status: 404, message: "The original attachment is missing. Upload it again.",
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("distinguishes a changed attachment from a preview request ID conflict", async () => {
    const source = { kind: "chat-resource" as const, chatId: "chat_1", relativePath: "references/b7d41932fa08/report.xlsx" };
    for (const code of ["file_version_changed", "request_id_conflict"]) {
      fetchMock.mockResolvedValueOnce({ ok: false, status: 409, text: async () => JSON.stringify({ code: 409, msg: "conflict", data: { code } }) });
      const result = prepareDocumentPreview({ source, requestId: "preview" });
      await expect(result).rejects.toMatchObject({ status: 409, data: { code } });
      if (code === "file_version_changed") await expect(result).rejects.toThrow("The attachment has changed");
      else await expect(result).rejects.not.toThrow("The attachment has changed");
    }
  });

  it.each(resourceRequests)("preserves status, code, data and diagnostics for %s errors", async (_name, request) => {
    const text = jest.fn(async () => JSON.stringify({
      code: 40301,
      msg: "access denied",
      data: { resourceId: "private" },
    }));
    fetchMock.mockResolvedValue({ ok: false, status: 403, text });

    await expect(request()).rejects.toMatchObject({
      name: "ApiError",
      status: 403,
      code: 40301,
      data: { resourceId: "private" },
      platformError: expect.objectContaining({ status: 403 }),
    });
    expect(text).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("preserves document content, revision, cancellation and auth in a resource read", async () => {
    const controller = new AbortController();
    const text = jest.fn(async () => "document content");
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      text,
      headers: new Headers({
        "X-Document-Kind": "document-text",
        "X-Document-Revision": "revision-2",
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Length": "16",
      }),
    });

    await expect(getResourceDocumentText("@chat/private.txt", {
      ...resourceOptions,
      signal: controller.signal,
    })).resolves.toEqual({
      content: "document content",
      revision: "revision-2",
      mimeType: "text/plain",
      sizeBytes: 16,
      documentKind: "document-text",
    });
    expect(fetchMock).toHaveBeenCalledWith("/api/resource?file=chat-1%2Fprivate.txt", expect.objectContaining({
      method: "GET",
      signal: controller.signal,
      headers: { Authorization: "Bearer resource-token", "X-Locale": "en-US" },
    }));
    expect(text).toHaveBeenCalledTimes(1);
  });
});
