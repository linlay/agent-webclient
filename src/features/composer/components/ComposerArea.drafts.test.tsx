/** @jest-environment jsdom */
import React, { act } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { AppProvider, useAppContext } from "@/app/state/AppContext";
import { ComposerArea } from "./ComposerArea";

jest.mock("./EngineSessionControls", () => ({ EngineSessionControls: () => null }));
jest.mock("rc-textarea/lib/calculateNodeHeight", () => () => ({ height: 30 }));
jest.mock("@/features/tools/components/buildin", () => ({ Buildin: {} }));
jest.mock("react-router-dom", () => ({
  useLocation: () => ({ search: "", pathname: "/" }),
  useNavigate: () => jest.fn(),
}));
jest.mock("@/features/transport/hooks/useRealtimeTransport", () => ({
  useRunTransport: () => ({}),
  useOptionalRealtimeTransport: () => null,
}));
jest.mock("@/shared/i18n", () => ({
  useI18n: () => ({ t: (key: string) => key }),
  t: (key: string) => key,
}));
jest.mock("@/features/btw/components/BtwProvider", () => ({ useBTW: () => ({}), useOptionalBTW: () => null }));
jest.mock("@/features/settings/components/SettingsOverlayProvider", () => ({ useSettingsOverlayActions: () => ({}) }));
jest.mock("@/features/composer/hooks/useAgentAvailability", () => ({ useAgentAvailability: () => ({ status: "available" }) }));
jest.mock("@/features/composer/hooks/useDesktopSelectionActions", () => ({ useDesktopSelectionActions: () => ({}) }));
jest.mock("@/features/composer/components/ComposerActions", () => ({ ComposerActions: () => null }));
jest.mock("@/features/composer/components/ComposerPopover", () => ({ ComposerPopover: ({ children }: React.PropsWithChildren) => children }));
jest.mock("@/features/surfaces/hooks/useOpenTarget", () => ({ useOpenTarget: () => jest.fn() }));
jest.mock("@/features/command-center/components/CommandOverlayProvider", () => ({ useCommandOverlayOpen: () => false }));
jest.mock("@/features/search/components/GlobalSearchOverlayProvider", () => ({ useGlobalSearchOpen: () => false }));

const longText = "日志开头\n" + "原文与换行\n".repeat(500) + "日志结尾";
const preview = '[aria-label="composer.pastedText.preview"]';

describe("ComposerArea draft navigation", () => {
  let root: Root;
  let container: HTMLDivElement;
  let app: ReturnType<typeof useAppContext>;

  function Harness({ visible }: { visible: boolean }) {
    app = useAppContext();
    return visible ? <ComposerArea /> : null;
  }

  function render(visible: boolean) {
    root.render(<AppProvider><Harness visible={visible} /></AppProvider>);
  }

  function switchChat(chatId: string) {
    app.dispatch({ type: "SET_CHAT_ID", chatId });
    app.dispatch({ type: "RESET_CONVERSATION" });
  }

  function input() {
    return container.querySelector<HTMLTextAreaElement>("#message-input")!;
  }

  function paste(text: string) {
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: { files: [], getData: () => text } });
    act(() => input().dispatchEvent(event));
    expect(event.defaultPrevented).toBe(true);
  }

  function press(key: string) {
    act(() => input().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })));
  }

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    act(() => render(true));
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it.each(["", "chat-a"])("keeps a paste in %j when a second switch overtakes draft restoration", chatId => {
    act(() => switchChat(chatId));
    paste(longText);
    expect(app.state.composerDraft).toBe(longText);
    expect(container.querySelector(preview)).not.toBeNull();

    act(() => {
      flushSync(() => switchChat("chat-b"));
      expect(input().value).toBe("");
      expect(container.querySelector(preview)).toBeNull();
      flushSync(() => switchChat(chatId));
    });

    expect(app.state.composerDraft).toBe(longText);
    expect(app.state.composerDraftByChatId[chatId]).toBe(longText);
    expect(app.state.composerDraftByChatId["chat-b"]).toBe("");
    expect(input().value).toBe("");
    expect(container.querySelector(preview)).not.toBeNull();
  });

  it("preserves pasted cards and surrounding text across a composer remount", () => {
    act(() => app.dispatch({ type: "SET_COMPOSER_DRAFT", draft: "前后" }));
    input().setSelectionRange(1, 1);
    paste(longText);
    act(() => switchChat("chat-b"));
    expect(input().value).toBe("");
    expect(container.querySelector(preview)).toBeNull();
    const sameText = "前" + longText + "后";
    act(() => app.dispatch({ type: "SET_COMPOSER_DRAFT", draft: sameText }));
    expect(input().value).toBe(sameText);
    expect(container.querySelector(preview)).toBeNull();
    act(() => render(false));
    act(() => switchChat(""));
    act(() => render(true));
    expect(app.state.composerDraft).toBe(sameText);
    expect(input().value).toBe("前后");
    expect(container.querySelector(preview)).not.toBeNull();
    act(() => container.querySelector<HTMLButtonElement>('[aria-label="composer.pastedText.remove"]')!.click());
    act(() => switchChat("chat-b"));
    expect(input().value).toBe(sameText);
    act(() => switchChat(""));
    expect(app.state.composerDraft).toBe("前后");
    expect(container.querySelector(preview)).toBeNull();
  });

  it("keeps the folded draft while browsing previous messages with the arrow keys", () => {
    act(() => {
      switchChat("chat-history");
      app.dispatch({ type: "SET_TIMELINE_NODE", id: "previous", node: {
        id: "previous", kind: "message", role: "user", text: "上一个问题", ts: 1,
      } });
      app.dispatch({ type: "APPEND_TIMELINE_ORDER", id: "previous" });
    });
    paste(longText);
    press("ArrowUp");
    expect(input().value).toBe("上一个问题");
    expect(container.querySelector(preview)).toBeNull();
    press("ArrowDown");
    expect(app.state.composerDraft).toBe(longText);
    expect(input().value).toBe("");
    expect(container.querySelector(preview)).not.toBeNull();
  });

  it.each([true, false])("clears a submitted draft and restores its card only on failure (accepted=%s)", accepted => {
    paste(longText);
    const sent = jest.fn(() => app.stateRef.current.composerDraft);
    window.addEventListener("agent:send-message", sent, { once: true });
    press("Enter");
    expect(sent).toHaveReturnedWith("");
    const [submission] = Object.values(app.state.submissionDrafts);
    expect(submission.message).toBe(longText);
    expect(container.querySelector(preview)).toBeNull();
    act(() => app.dispatch({ type: "SETTLE_COMPOSER_SUBMISSION", requestId: submission.requestId, accepted }));
    if (accepted) {
      expect(app.state.composerDraft).toBe("");
      // A new plain draft with identical text must not revive a sent card.
      act(() => app.dispatch({ type: "SET_COMPOSER_DRAFT", draft: longText }));
      expect(input().value).toBe(longText);
      expect(container.querySelector(preview)).toBeNull();
    } else {
      expect(app.state.composerDraft).toBe(longText);
      expect(input().value).toBe("");
      expect(container.querySelector(preview)).not.toBeNull();
    }
  });

  it("applies successive functional edits to the latest draft before a chat switch", () => {
    const append = (draft: string) => window.dispatchEvent(new CustomEvent("agent:set-composer-draft", {
      detail: { draft, append: true },
    }));
    act(() => { append("first"); append("second"); });
    act(() => switchChat("chat-b"));
    act(() => switchChat(""));
    expect(input().value).toBe("first\n\n---\n\nsecond");
  });
});
