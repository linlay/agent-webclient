/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { createCache } from "@ant-design/cssinjs";
import { applyReadOnlyStreamEvent, createReplayState } from "@/features/conversation/lib/conversationReplay";
import { AIArtifactEventTypeEnum } from "@/shared/contracts/agentEvents";
import { getI18nRuntimeConfig, useI18n } from "@/shared/i18n";
import type { ConversationPreviewProps } from "@/features/conversation/components/ConversationPreview";
import { Transcript } from "./Transcript";

jest.mock("@/features/conversation/components/ConversationPreview", () => ({
  ConversationPreview: ({ data }: ConversationPreviewProps) => {
    const { t } = useI18n();
    return <section aria-label={t("timeline.toolPill.copy.action")}>
      {data.nodes.map((node) => <p key={node.id}>{node.text}</p>)}
    </section>;
  },
}));

it("downloads the selected artifact when two artifacts share a URL", () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const host = document.createElement("div");
  document.body.append(host);
  const shadow = host.attachShadow({ mode: "open" });
  const mount = document.createElement("div");
  shadow.append(mount);
  const root = createRoot(mount);
  const state = createReplayState();
  state.chatId = "chat-1";
  const common = { url: "reports/reply.txt", sizeBytes: 5, mimeType: "text/plain" };
  const first = { ...common, artifactId: "first", name: "First", sha256: "hash-first", storageType: "pan" };
  const second = { ...common, artifactId: "second", name: "Second", sha256: "hash-second", storageType: "chat" };
  applyReadOnlyStreamEvent(state, { type: AIArtifactEventTypeEnum.Publish, timestamp: 1_710_000_000_000, artifacts: [first, second] });
  const download = jest.fn();

  try {
    act(() => root.render(<Transcript chatId={state.chatId} theme="light" locale="zh-CN" state={state} notices={new Map()}
      mount={mount} shadow={shadow} cache={createCache()} resources={new Map([[common.url, {
        ...second, storageType: "chat",
      }]])} download={download} />));
    const buttons = mount.querySelectorAll(".qfc-chat-artifacts button");
    expect([...buttons].map((button) => button.textContent)).toEqual(["First", "Second"]);
    act(() => buttons[0].dispatchEvent(new MouseEvent("click", { bubbles: true })));
    act(() => buttons[1].dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(download).toHaveBeenNthCalledWith(1, expect.objectContaining(first));
    expect(download).toHaveBeenNthCalledWith(2, expect.objectContaining(second));
  } finally {
    act(() => root.unmount());
    host.remove();
  }
});

it("updates one transcript's notices and controls without changing the page locale", () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const originalLang = document.documentElement.lang;
  const originalConfig = getI18nRuntimeConfig();
  document.documentElement.lang = "fr";
  const host = document.createElement("div");
  document.body.append(host);
  const shadow = host.attachShadow({ mode: "open" });
  const mount = document.createElement("div");
  shadow.append(mount);
  const root = createRoot(mount);
  const state = createReplayState();
  applyReadOnlyStreamEvent(state, { type: "request.query", requestId: "message", message: "消息原文" });
  applyReadOnlyStreamEvent(state, { type: "compact.complete", compactId: "demo", level: "l1_tools" });
  const props = {
    chatId: "chat-1", shadow, mount, state, resources: new Map(), cache: createCache(),
    notices: new Map([["compact_demo", {
      "zh-CN": { text: "已压缩工具上下文" },
      "en-US": { text: "Tool context compacted" },
    }]]),
  };
  const render = (locale: "zh-CN" | "en-US") => root.render(<>
    <Transcript {...props} locale={locale} theme={locale === "en-US" ? "dark" : "light"} />
    <Transcript {...props} locale="zh-CN" theme="light" />
  </>);

  try {
    act(() => render("zh-CN"));
    const [first, second] = mount.querySelectorAll("section");
    expect(first.getAttribute("aria-label")).toBe("复制");
    act(() => render("en-US"));
    expect(mount.querySelector("section")).toBe(first);
    expect(first.getAttribute("aria-label")).toBe("Copy");
    expect(first.textContent).toBe("消息原文Tool context compacted");
    expect(second.getAttribute("aria-label")).toBe("复制");
    expect(second.textContent).toBe("消息原文已压缩工具上下文");
    expect(document.documentElement.lang).toBe("fr");
    expect(getI18nRuntimeConfig()).toBe(originalConfig);
  } finally {
    act(() => root.unmount());
    host.remove();
    document.documentElement.lang = originalLang;
  }
});
