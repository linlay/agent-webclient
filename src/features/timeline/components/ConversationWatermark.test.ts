import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  buildConversationWatermarkDataUri,
  buildConversationWatermarkSvg,
  ConversationWatermark,
  getWatermarkText,
  shouldRenderConversationWatermark,
} from "@/features/timeline/components/ConversationWatermark";
import { useCurrentChatUser } from "@/shared/hooks/useCurrentChatUser";

jest.mock("@/shared/hooks/useCurrentChatUser", () => ({
  useCurrentChatUser: jest.fn(),
}));

const useCurrentChatUserMock = useCurrentChatUser as jest.Mock;

describe("ConversationWatermark", () => {
  afterEach(() => {
    useCurrentChatUserMock.mockReset();
  });

  it("shows name and account on one line when they differ, otherwise only the account", () => {
    expect(getWatermarkText({ sub: "900030", name: "李可" })).toBe("李可 900030");
    expect(getWatermarkText({ sub: "alice", name: "alice" })).toBe("alice");
    expect(getWatermarkText({ sub: "alice" })).toBe("alice");
    expect(getWatermarkText({ sub: "   " })).toBe("");
  });

  it("escapes SVG text and caps long identity lines", () => {
    const svg = buildConversationWatermarkSvg({ sub: "a&b<c>", name: "\"Alice\"" });
    expect(svg).toContain("&quot;Alice&quot;");
    expect(svg).toContain("a&amp;b&lt;c&gt;");
    expect(svg.match(/<text /g)).toHaveLength(1);
    const longName = "x".repeat(40);
    const text = getWatermarkText({ sub: "alice", name: longName });
    expect(text).toHaveLength(20);
    expect(text.endsWith("…")).toBe(true);
  });

  it("builds an encoded SVG background only from a real identity", () => {
    const dataUri = buildConversationWatermarkDataUri({ sub: "alice", name: "Alice" });
    expect(dataUri.startsWith('url("data:image/svg+xml;charset=utf-8,')).toBe(true);
    expect(decodeURIComponent(dataUri)).toContain("Alice");
    expect(decodeURIComponent(dataUri)).toContain("alice");
    expect(buildConversationWatermarkDataUri({ sub: "" })).toBe("");
  });

  it("renders nothing without a user identity and renders the watermark with one", () => {
    useCurrentChatUserMock.mockReturnValue(null);
    const empty = renderToStaticMarkup(React.createElement(ConversationWatermark));
    expect(empty).toBe("");

    useCurrentChatUserMock.mockReturnValue({ sub: "alice", name: "Alice" });
    const markup = renderToStaticMarkup(React.createElement(ConversationWatermark));
    expect(markup).toContain("data-conversation-watermark");
    expect(markup).toContain("background-image");
  });

  it("mounts on editable existing chats but not new chats, previews, or other surfaces", () => {
    expect(shouldRenderConversationWatermark("main", false, true)).toBe(true);
    expect(shouldRenderConversationWatermark("agent", false, true)).toBe(true);
    expect(shouldRenderConversationWatermark("agent", false, false)).toBe(false);
    expect(shouldRenderConversationWatermark("agent", true, true)).toBe(false);
    expect(shouldRenderConversationWatermark("preview", false, true)).toBe(false);
    expect(shouldRenderConversationWatermark("copilot", false, true)).toBe(false);
  });
});
