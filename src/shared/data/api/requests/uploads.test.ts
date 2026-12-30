import { Blob } from "buffer";
import { extractUploadChatId, extractUploadReferences, uploadFile } from "@/shared/data/api/requests/uploads";
import { setupRequestHarness } from "@/shared/data/__testUtils__/requestHarness";

describe("requests/uploads request contracts", () => {
  const { fetchMock } = setupRequestHarness();

  const file = new Blob(["a"]);
  const upload = { id: "u", name: "a", type: "file", url: "@chat/a" };
  const reply = (data: unknown) => fetchMock.mockResolvedValueOnce({ok: true, status: 200,
    text: async () => JSON.stringify({code: 0, data})});
  it("uses a native chat ID and a target query for the first upload and subsequent files", async () => {
    for (const chatId of [undefined, "~a~chat"]) {
      reply({ chatId: "chat", targetDeviceId: "a", upload });
      const response = await uploadFile({ file, filename: "a", agentKey: "~a~bot", chatId });
      expect(extractUploadChatId(response.data)).toBe("~a~chat");
      const [path, options] = fetchMock.mock.calls.at(-1)!;
      expect(path).toBe("/api/upload?targetDeviceId=a");
      expect(options.body.get("chatId")).toBe(chatId ? "chat" : null);
      expect(options.body.get("agentKey")).toBeNull();
    }
  });
  it.each(["b7d41932fa08", "u-" + "f".repeat(32)])("retains the remote upload version %s", async version => {
    const reference = { ...upload, url: `@chat/references/${version}/a`, sizeBytes: 1, sha256: "a".repeat(64) };
    reply({ chatId: "c", targetDeviceId: "a", upload: reference });
    const result = await uploadFile({ file, filename: "a", chatId: "~a~c" });
    expect(extractUploadChatId(result.data)).toBe("~a~c");
    expect(extractUploadReferences(result.data)).toMatchObject([reference]);
  });
  it.each(["b7d41932fa0", "b7d41932fa080", "B7D41932FA08", "b7d41932fa0z", "u-b7d41932fa08"])(
    "rejects an invalid upload version %s", async version => {
      reply({ chatId: "c", upload: { ...upload, url: `@chat/references/${version}/a` } });
      await expect(uploadFile({ file, filename: "a", chatId: "c" })).rejects.toThrow();
    },
  );
  it("rejects conflicting targets before submitting", async () => {
    await expect(uploadFile({file, chatId:"~a~c", agentKey:"~b~bot"})).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it.each([
    ["~a~c", {chatId:"c",upload}], ["~a~c",{chatId:"c",targetDeviceId:"b",upload}],
    ["~a~c",{chatId:"other",targetDeviceId:"a",upload}], ["c",{chatId:"c",targetDeviceId:"a",upload}],
    ["c",{chatId:"c",upload:{}}], ["c",{chatId:"c",upload:{...upload,url:"@chat/../a"}}],
    ["~a~c",{chatId:"c",targetDeviceId:"a",upload:{...upload,url:"@chat/other/a"}}],
    ["",{chatId:"~a~c",upload}], ["c",{chatId:"c",upload:{...upload,url:""}}],
  ] as const)("rejects an invalid receipt for %s", async (chatId, data) => {
    reply(data);
    await expect(uploadFile({file,filename:"a",chatId})).rejects.toThrow();
  });

  it("uploads files with a single multipart request", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          code: 0,
          msg: "ok",
          data: {
            requestId: "upload_req_1",
            chatId: "chat_1",
            upload: {
              id: "r01",
              type: "file",
              name: "demo.txt",
              mimeType: "text/plain",
              sizeBytes: 4,
              url: "/api/resource?file=chat_1%2Fdemo.txt",
              sha256: "abc123",
            },
          },
        }),
    });

    const blob = new Blob(["demo"], { type: "text/plain" });

    await uploadFile({
      file: blob,
      filename: "demo.txt",
      requestId: "upload_req_1",
      chatId: "chat_1",
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [uploadUrl, uploadOptions] = fetchMock.mock.calls[0] as [
      string,
      RequestInit,
    ];
    expect(uploadUrl).toBe("/api/upload");
    expect(uploadOptions.method).toBe("POST");
    expect(uploadOptions.headers).toEqual({ "X-Locale": "zh-CN" });
    expect(uploadOptions.body).toBeInstanceOf(FormData);

    const formData = uploadOptions.body as FormData;
    expect(formData.get("requestId")).toBe("upload_req_1");
    expect(formData.get("chatId")).toBe("chat_1");
    expect(formData.get("sha256")).toBeNull();
    const file = formData.get("file");
    expect(file).toBeInstanceOf(File);
    expect((file as File).name).toBe("demo.txt");
    expect((file as File).type).toBe("text/plain");
    await expect((file as File).text()).resolves.toBe("demo");
  });

  it("exposes the uploaded chat id from the new upload response", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          code: 0,
          msg: "ok",
          data: {
            requestId: "upload_req_2",
            chatId: "chat_generated",
            upload: {
              id: "r01",
              type: "image",
              name: "photo.png",
              path: "/workspace/photo.png",
              mimeType: "image/png",
              sizeBytes: 3,
              url: "/api/resource?file=chat_generated%2Fphoto.png",
              sha256: "def456",
            },
          },
        }),
    });

    const blob = new Blob(["img"], { type: "image/png" });
    const response = await uploadFile({
      file: blob,
      filename: "photo.png",
      requestId: "upload_req_2",
    });

    expect(extractUploadChatId(response.data)).toBe("chat_generated");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("extracts upload references from the new upload response", () => {
    expect(
      extractUploadReferences({
        references: [{ id: "ref_1" }],
      }),
    ).toEqual([{ id: "ref_1" }]);

    expect(
      extractUploadReferences({
        upload: {
          id: "r02",
          type: "image",
          name: "photo.png",
          path: "/workspace/photo.png",
          mimeType: "image/png",
          sizeBytes: 3,
          url: "/api/resource?file=chat_generated%2Fphoto.png",
          sha256: "def456",
        },
      }),
    ).toEqual([
      {
        id: "r02",
        type: "image",
        name: "photo.png",
        path: "/workspace/photo.png",
        mimeType: "image/png",
        sizeBytes: 3,
        url: "/api/resource?file=chat_generated%2Fphoto.png",
        sha256: "def456",
      },
    ]);

    expect(extractUploadReferences(null)).toEqual([]);
  });
});
