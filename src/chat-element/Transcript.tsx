import React, { createContext, useContext, useMemo } from "react";
import { ConfigProvider, theme as antdTheme } from "antd";
import { createCache, StyleProvider } from "@ant-design/cssinjs";
import { ConversationPreview } from "@/features/conversation/components/ConversationPreview";
import { conversationPreviewDataFromReplay } from "@/features/conversation/lib/conversationPreviewData";
import type { ReplayState } from "@/features/conversation/lib/conversationReplay";
import type { EventNotice } from "@/features/events/lib/eventProcessorTypes";
import { I18nProvider, useI18n, type Locale } from "@/shared/i18n";
import { ConversationMarkdown, type ConversationMarkdownComponents, type ConversationMarkdownElementProps } from "@/shared/ui/ConversationMarkdown";
import { ConversationMarkdownCode, type ConversationMarkdownCodeProps } from "@/shared/ui/markdown-code/ConversationMarkdownCode";
import { UiButton } from "@/shared/ui/UiButton";
import type { ChatResource, ChatTheme } from "./types";

export type LocalizedNotice = Record<Locale, EventNotice>;

export interface TranscriptProps {
  chatId: string;
  theme: ChatTheme;
  locale: Locale;
  shadow: ShadowRoot;
  mount: HTMLElement;
  cache: ReturnType<typeof createCache>;
  state: ReplayState;
  notices: ReadonlyMap<string, LocalizedNotice>;
  resources: ReadonlyMap<string, ChatResource | null>;
  download?: (resource: ChatResource) => void;
}

const DiagramThemeContext = createContext<ChatTheme>("light");

function ThemedMarkdownCode(props: ConversationMarkdownCodeProps) {
  const theme = useContext(DiagramThemeContext);
  return <ConversationMarkdownCode {...props} diagramTheme={theme} />;
}

export function Transcript({ theme, locale, shadow, mount, cache, ...content }: TranscriptProps) {
  return <StyleProvider container={shadow} cache={cache} autoClear>
    <ConfigProvider theme={{ algorithm: theme === "dark" ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm }}
      getPopupContainer={(trigger) => trigger?.parentElement ?? mount}>
      <I18nProvider locale={locale} scope="instance">
        <DiagramThemeContext.Provider value={theme}>
          <TranscriptContent {...content} />
        </DiagramThemeContext.Provider>
      </I18nProvider>
    </ConfigProvider>
  </StyleProvider>;
}

function TranscriptContent({ chatId, state, notices, resources, download }: Pick<TranscriptProps,
  "chatId" | "state" | "notices" | "resources" | "download"
>) {
  const { t, locale } = useI18n();
  const data = conversationPreviewDataFromReplay(undefined, { state });
  data.nodes = data.nodes.map((node) => {
    const notice = notices.get(node.id)?.[locale];
    return notice ? { ...node, ...notice } : node;
  });
  const markdownComponents = useMemo<ConversationMarkdownComponents>(() => ({
    a: ({ href, children, title }: ConversationMarkdownElementProps<{ href?: string; title?: string }>) => {
      const resource = resources.get(href?.trim() || "");
      if (resource && download) return <UiButton size="sm" onClick={() => download(resource)}>{children}</UiButton>;
      return resource === undefined && href && /^https?:\/\//iu.test(href)
        ? <a href={href} title={title} target="_blank" rel="noopener noreferrer">{children}</a>
        : <span title={title}>{children}</span>;
    },
    img: ({ src, alt }: ConversationMarkdownElementProps<{ src?: string; alt?: string }>) => {
      const resource = resources.get(src?.trim() || "");
      if (resource && download) return <UiButton size="sm" onClick={() => download(resource)}>{alt || resource.name}</UiButton>;
      return resource === undefined && src && /^https?:\/\//iu.test(src)
        ? <img src={src} alt={alt || ""} loading="lazy" referrerPolicy="no-referrer" />
        : <span>{alt}</span>;
    },
  }), [download, resources]);
  return <>
    <div className="qfc-chat-messages">
      <ConversationPreview key={chatId} startAtBottom agents={[]}
        data={data} timeLocale={locale}
        renderMarkdown={({ content, isStreaming }) => <ConversationMarkdown content={content}
          isStreaming={isStreaming} codeComponent={ThemedMarkdownCode} components={markdownComponents} />}
        renderAttachment={(attachment) => {
          const resource = resources.get(attachment.url || "");
          return resource && download
            ? <UiButton size="sm" onClick={() => download(resource)}>{attachment.name}</UiButton>
            : <span>{attachment.name}</span>;
        }} />
    </div>
    {state.artifacts.length > 0 && <ul className="qfc-chat-artifacts" aria-label={t("rightSidebar.overview.artifacts.title")}>
      {state.artifacts.map(({ artifactId, artifact }) => <li key={artifactId}>
        {download
          ? <UiButton size="sm" onClick={() => download({ ...artifact, artifactId })}>{artifact.name}</UiButton>
          : artifact.name
        }
      </li>)}
    </ul>}
  </>;
}
