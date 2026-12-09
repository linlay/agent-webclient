import React from "react";
import { createRoot, type Root } from "react-dom/client";
import { createCache } from "@ant-design/cssinjs";
import { applyReadOnlyStreamEvent, createReplayState, replayEvent } from "@/features/conversation/lib/conversationReplay";
import type { ProjectEventNotice } from "@/features/events/lib/eventProcessorTypes";
import type { AgentEvent } from "@/shared/contracts/agentEvents";
import iconSprite from "@/shared/icons/material/sprite.svg?source";
import { buildI18nRuntimeConfig, DEFAULT_LOCALE, DEFAULT_LOCALES, translateMessage, type Locale } from "@/shared/i18n";
import "@/shared/styles/globals.css";
import "katex/dist/katex.min.css";
import { Transcript, type LocalizedNotice, type TranscriptProps } from "./Transcript";
import type { ChatEvent, ChatFeed, ChatResource, ChatSession, ChatTheme, ConnectionState } from "./types";
import "./qfc-ai-chat.css";

export type { ChatEvent, ChatFeed, ChatResource, ChatSession, ChatTheme, ConnectionState } from "./types";

const noticeConfig = {
  "zh-CN": buildI18nRuntimeConfig({ locale: "zh-CN" }),
  "en-US": buildI18nRuntimeConfig({ locale: "en-US" }),
};

function readTheme(value: string | null): ChatTheme | undefined {
  return value === "light" || value === "dark" ? value : undefined;
}

function withAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    void promise.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
    if (signal.aborted) abort();
  });
}

function rememberResources(records: unknown, resources: Map<string, ChatResource | null>): void {
  if (!Array.isArray(records)) return;
  for (const record of records as unknown[]) {
    if (!record || typeof record !== "object" || !("url" in record) || typeof record.url !== "string" || !record.url.trim()) continue;
    if ("type" in record && record.type && record.type !== "file") continue;
    const resource = record as Partial<ChatResource> & { url: string };
    const key = resource.url.trim();
    const next = {
      ...resource,
      name: resource.name || resource.url,
      mimeType: resource.mimeType || "application/octet-stream",
      sizeBytes: resource.sizeBytes ?? 0,
    };
    const previous = resources.get(key);
    // A URL-only link cannot select between distinct resources.
    const ambiguous = previous === null || (previous && (
      previous.artifactId !== next.artifactId || previous.storageType !== next.storageType
      || previous.sha256 !== next.sha256 || previous.name !== next.name
    ));
    resources.set(key, ambiguous ? null : next);
  }
}

export class QfcAiChat extends HTMLElement {
  static observedAttributes = ["lang", "theme"];

  readonly #shadow = this.attachShadow({ mode: "open" });
  readonly #status = this.ownerDocument.createElement("div");
  readonly #mount = this.ownerDocument.createElement("div");
  readonly #empty = this.ownerDocument.createElement("slot");
  readonly #stylesReady: Promise<void>;
  #root?: Root;
  #lifetime?: AbortController;
  #frame?: number;
  #render?: () => void;
  #sessionTheme?: ChatTheme;
  #theme: ChatTheme = "light";
  #connection: ConnectionState = "connected";

  constructor() {
    super();
    const styles = this.ownerDocument.createElement("link");
    styles.rel = "stylesheet";
    styles.href = new URL("./qfc-ai-chat.css", import.meta.url).href;
    this.#stylesReady = new Promise((resolve, reject) => {
      styles.addEventListener("load", () => resolve(), { once: true });
      styles.addEventListener("error", () => reject(new Error("Unable to load qfc-ai-chat.css")), { once: true });
    });
    void this.#stylesReady.catch(() => undefined);
    this.#status.setAttribute("role", "status");
    this.#status.className = "qfc-chat-connection";
    this.#status.lang = DEFAULT_LOCALE;
    this.#mount.className = "qfc-chat-theme";
    this.#mount.lang = DEFAULT_LOCALE;
    this.#mount.dataset.theme = this.#theme;
    this.#mount.hidden = true;
    this.#empty.name = "empty";
    const sprite = new DOMParser().parseFromString(iconSprite, "image/svg+xml").documentElement;
    sprite.setAttribute("aria-hidden", "true");
    sprite.setAttribute("style", "display:none");
    this.#shadow.append(styles, this.#status, this.#mount, this.#empty, sprite);
  }

  attributeChangedCallback(name: string, _previous: string | null, value: string | null): void {
    if (name === "lang") {
      this.#status.lang = this.#mount.lang = this.#locale;
      this.#updateConnection();
    } else {
      this.#theme = readTheme(value) ?? this.#sessionTheme ?? "light";
      this.#mount.dataset.theme = this.#theme;
    }
    this.#scheduleRender();
  }

  disconnectedCallback(): void {
    this.#reset();
  }

  get #locale(): Locale {
    return this.getAttribute("lang") === "en-US" ? "en-US" : DEFAULT_LOCALE;
  }

  #updateConnection(): void {
    this.#status.textContent = this.#connection === "connected"
      ? ""
      : DEFAULT_LOCALES[this.#locale][`chatElement.${this.#connection}`];
  }

  #scheduleRender(): void {
    if (this.#render) this.#frame ??= requestAnimationFrame(this.#render);
  }

  #reset(): void {
    this.#lifetime?.abort(new DOMException("Chat feed is no longer active", "AbortError"));
    this.#lifetime = undefined;
    if (this.#frame !== undefined) cancelAnimationFrame(this.#frame);
    this.#frame = undefined;
    this.#render = undefined;
    this.#sessionTheme = undefined;
    this.#root?.unmount();
    this.#root = undefined;
    this.#connection = "connected";
    this.#updateConnection();
    this.#empty.hidden = false;
    this.#mount.hidden = true;
  }

  async setSession<Event extends ChatEvent>({ chatId, history = [], onDownload, theme }: ChatSession<Event>): Promise<ChatFeed> {
    if (typeof chatId !== "string" || !chatId.trim()) throw new TypeError("chatId must be a non-empty string");
    if (!this.isConnected) throw new DOMException("Connect qfc-ai-chat before setting a session", "InvalidStateError");
    if (theme !== undefined && theme !== "light" && theme !== "dark") throw new TypeError('theme must be "light" or "dark"');

    this.#reset();
    const lifetime = new AbortController();
    this.#lifetime = lifetime;
    const { signal } = lifetime;
    this.#sessionTheme = theme;
    this.#theme = theme ?? readTheme(this.getAttribute("theme")) ?? "light";
    this.#mount.dataset.theme = this.#theme;
    const state = createReplayState();
    state.chatId = chatId.trim();
    const resources = new Map<string, ChatResource | null>();
    const notices = new Map<string, LocalizedNotice>();
    const projectNotice: ProjectEventNotice = (nodeId, format) => {
      const notice = {
        "zh-CN": format((key, params) => translateMessage(key, params, noticeConfig["zh-CN"])),
        "en-US": format((key, params) => translateMessage(key, params, noticeConfig["en-US"])),
      };
      notices.set(nodeId, notice);
      return notice[this.#locale];
    };
    let consuming = false;

    const apply = (event: ChatEvent, project: typeof replayEvent) => {
      signal.throwIfAborted();
      if (!event || typeof event.type !== "string" || !event.type) throw new TypeError("A chat event requires type");
      if (event.chatId && event.chatId !== state.chatId) throw new TypeError("Event belongs to a different chat");
      // The WebClient processors interpret protocol-specific fields and use the same
      // wire keys as the legacy bundle for query, content and artifact events.
      const wire = event as AgentEvent;
      project(state, wire, projectNotice);
      rememberResources(wire.references, resources);
      if (wire.type === "artifact.publish") rememberResources(wire.artifacts, resources);
      this.#empty.hidden = true;
      this.#mount.hidden = false;
    };

    const download = onDownload && ((resource: ChatResource) => {
      void Promise.resolve().then(() => {
        signal.throwIfAborted();
        return onDownload({ chatId, resource });
      }).catch((error: unknown) => {
        if (!signal.aborted) this.dispatchEvent(new CustomEvent("qfc-chat-download-error", {
          detail: { chatId, resource, error }, bubbles: true, composed: true,
        }));
      });
    });

    const transcript: Omit<TranscriptProps, "theme" | "locale"> = {
      chatId, shadow: this.#shadow, mount: this.#mount,
      state, notices, resources, download, cache: createCache(),
    };
    const render = () => {
      this.#frame = undefined;
      this.#root?.render(<Transcript {...transcript} theme={this.#theme} locale={this.#locale} />);
    };
    const append: ChatFeed["append"] = async (event) => {
      apply(event, applyReadOnlyStreamEvent);
      // Process events in call order and paint at most once per animation frame.
      this.#scheduleRender();
    };

    try {
      await withAbort(this.#stylesReady, signal);
      signal.throwIfAborted();
      for (const event of history) apply(event, replayEvent);
      this.#root = createRoot(this.#mount);
      this.#render = render;
      render();
    } catch (error) {
      if (this.#lifetime === lifetime) this.#reset();
      throw error;
    }

    return {
      append,
      consume: async (openStream) => {
        signal.throwIfAborted();
        if (consuming) throw new DOMException("A stream is already being consumed", "InvalidStateError");
        consuming = true;
        try {
          await withAbort((async () => {
            for await (const event of openStream(signal)) await append(event);
          })(), signal);
        } finally {
          consuming = false;
        }
      },
      setConnectionState: (connection) => {
        signal.throwIfAborted();
        this.#connection = connection;
        this.#updateConnection();
      },
    };
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "qfc-ai-chat": QfcAiChat;
  }
}

if (!customElements.get("qfc-ai-chat")) customElements.define("qfc-ai-chat", QfcAiChat);
