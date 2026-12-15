import React, {
  useCallback,
  useEffect,
  useRef,
  useMemo,
  useState,
} from "react";
import { Collapse, Flex, Tooltip } from "antd";
import type { ComponentProps } from "@ant-design/x-markdown";
import { MarkdownECharts } from "./MarkdownECharts";
import { MarkdownMermaid } from "./MarkdownMermaid";
import { MarkdownHtmlPreview, MarkdownHtmlReceiving } from "./MarkdownHtmlPreview";
import { isCompleteHtmlDocument } from "./htmlPreviewDocument";
import { MaterialIcon } from "../MaterialIcon";
import { UiButton } from "../UiButton";
import { useI18n } from "@/shared/i18n";
import { useMarkdownStreaming } from "../MarkdownStreamingContext";
import { copyWebText } from "@/shared/utils/webClipboard";
import styles from "./index.module.css";
import { useHighlightCode } from "./useHighlight";
import "./highlight-theme.css";

declare const __AI_CHAT_HOST_DIAGRAMS__: boolean | undefined;

const diagramsFromHost = typeof __AI_CHAT_HOST_DIAGRAMS__ !== "undefined" && __AI_CHAT_HOST_DIAGRAMS__;

export type ConversationMarkdownCodeProps = ComponentProps<{
  copyCode?: (text: string) => void | Promise<void>;
  extraActions?: React.ReactNode;
  htmlPreview?: boolean;
  diagramTheme?: "light" | "dark";
}>;

const CODE_COLLAPSE_CLASS_NAME = [
  styles.Collapse,
  "tw:bg-bg-elev-1",
].join(" ");

export function getMarkdownCodeLanguage(lang?: string): string {
  return (lang || "").trim().split(/\s+/u)[0]?.toLowerCase() || "plaintext";
}

export function isEChartsLanguage(lang?: string): boolean {
  const language = getMarkdownCodeLanguage(lang);
  return language === "echart" || language === "echarts";
}

export function isMermaidLanguage(lang?: string): boolean {
  const language = getMarkdownCodeLanguage(lang);
  return language === "mermaid" || language === "mmd" || language === "mermind";
}

export function textFromReactNode(node: React.ReactNode): string {
  if (typeof node === "string" || typeof node === "number") {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(textFromReactNode).join("");
  }
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return textFromReactNode(node.props.children);
  }
  return "";
}

export const ConversationMarkdownCode: React.FC<ConversationMarkdownCodeProps> = ({
  lang,
  block,
  streamStatus,
  children,
  domNode: _domNode,
  copyCode,
  extraActions,
  htmlPreview = false,
  diagramTheme,
  ...rest
}) => {
  const { t } = useI18n();
  const isStreaming = useMarkdownStreaming();
  const language = useMemo(() => getMarkdownCodeLanguage(lang), [lang]);
  const text = useMemo(() => textFromReactNode(children), [children]);
  const host = typeof window === "undefined" ? undefined : window as Window & {
    echarts?: { init?: unknown };
    mermaid?: { render?: unknown };
  };
  const showECharts = isEChartsLanguage(language) && (!diagramsFromHost || typeof host?.echarts?.init === "function");
  const showMermaid = isMermaidLanguage(language) && (!diagramsFromHost || typeof host?.mermaid?.render === "function");
  // highlight.js escapes source text and emits only span wrappers.
  const highlightedHtml = useHighlightCode(text, language);
  const canPreviewHtml = htmlPreview && language === "html" && streamStatus === "done";
  const autoPreviewHtml = canPreviewHtml && isCompleteHtmlDocument(text);
  const receivingHtml = htmlPreview && language === "html" && streamStatus === "loading" && isStreaming;
  const svgSource = useMemo(() => {
    if (!block || language !== "svg" || streamStatus !== "done" || !text.trim()) return null;
    try {
      return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`;
    } catch {
      return null;
    }
  }, [block, language, streamStatus, text]);
  const [svgResult, setSvgResult] = useState<{ source: string; loaded: boolean } | null>(null);
  const svgLoaded = svgResult?.source === svgSource && svgResult.loaded;
  const svgFailed = svgResult?.source === svgSource && !svgResult.loaded;
  const [activeKey, setActiveKey] = useState<string | string[] | null>(null);
  const [copyStatus, setCopyStatus] = useState("");
  const copyRequest = useRef(0);
  useEffect(() => () => { copyRequest.current += 1; }, [text]);
  const handleCopy = useCallback(async (event: React.MouseEvent) => {
    event.stopPropagation();
    const request = ++copyRequest.current;
    try {
      await (copyCode ? copyCode(text) : copyWebText(text));
      if (!copyCode && request === copyRequest.current) setCopyStatus(t("timeline.toolPill.copy.copied"));
    } catch {
      if (!copyCode && request === copyRequest.current) setCopyStatus(t("timeline.toolPill.copy.failed"));
    }
  }, [copyCode, text, t]);

  if (!block) {
    return <code {...rest}>{children}</code>;
  }

  return (
    <Flex vertical gap={10} className={styles.Block}>
      {showECharts ? (
        <MarkdownECharts code={text} streamStatus={streamStatus} diagramTheme={diagramTheme} />
      ) : null}
      {showMermaid ? (
        <MarkdownMermaid code={text} streamStatus={streamStatus} diagramTheme={diagramTheme} />
      ) : null}
      {canPreviewHtml ? <MarkdownHtmlPreview code={text} autoStart={autoPreviewHtml} /> : null}
      {receivingHtml ? <MarkdownHtmlReceiving /> : null}
      {svgSource && !svgFailed ? (
        <img
          key={svgSource}
          className={styles.SvgPreview}
          src={svgSource}
          alt={t("markdown.svgPreview")}
          hidden={!svgLoaded}
          onLoad={() => setSvgResult({ source: svgSource, loaded: true })}
          onError={() => setSvgResult({ source: svgSource, loaded: false })}
        />
      ) : null}
      <Collapse
        className={CODE_COLLAPSE_CLASS_NAME}
        activeKey={activeKey ?? (showECharts || showMermaid || svgLoaded || autoPreviewHtml || receivingHtml ? "" : language)}
        onChange={setActiveKey}
        ghost
        expandIcon={({ isActive }) => (
          <span className={isActive ? styles.ExpandIconOpen : styles.ExpandIcon}>
            <MaterialIcon name="chevron_right" />
          </span>
        )}
        items={[
          {
            key: language,
            label: language,
            children: (
              <code
                className="hljs"
                dangerouslySetInnerHTML={highlightedHtml}
              />
            ),
            extra: (
              <Flex align="center">
                <Tooltip title={t("markdown.copy")}>
                  <UiButton
                    variant="ghost"
                    className="ui-icon-hover-24"
                    iconOnly
                    onClick={handleCopy}
                  >
                    <MaterialIcon name="content_copy" />
                  </UiButton>
                </Tooltip>
                {!copyCode && copyStatus && <span role="status">{copyStatus}</span>}
                {extraActions}
              </Flex>
            ),
          },
        ]}
      />
    </Flex>
  );
};
