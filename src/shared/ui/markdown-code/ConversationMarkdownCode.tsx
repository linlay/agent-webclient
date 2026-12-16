import React, {
  useCallback,
  useEffect,
  useRef,
  useMemo,
  useState,
} from "react";
import { Collapse, Dropdown, Flex, Tooltip, type MenuProps } from "antd";
import type { ComponentProps } from "@ant-design/x-markdown";
import { MarkdownECharts } from "./MarkdownECharts";
import {
  MERMAID_ZOOM_DEFAULT,
  MarkdownMermaid,
  MarkdownMermaidToolbar,
  getNextMermaidZoom,
  type MermaidExportHandle,
  type MermaidStatusSnapshot,
  type MermaidZoomAction,
} from "./MarkdownMermaid";
import {
  MERMAID_PNG_FILENAME,
  copyPngBlobToClipboard,
  downloadPngBlobInBrowser,
  type MermaidPreviewPayload,
} from "./mermaidExport";
import { MermaidFullscreenModal } from "./MermaidFullscreenModal";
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
  copyImage?: (getBlob: () => Promise<Blob>) => void | Promise<void>;
  saveImage?: (blob: Blob, filename: string) => void | Promise<void>;
  openMermaidPreview?: (payload: MermaidPreviewPayload) => boolean | Promise<boolean>;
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
  copyImage,
  saveImage,
  openMermaidPreview,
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
  const [mermaidZoom, setMermaidZoom] = useState(MERMAID_ZOOM_DEFAULT);
  const [mermaidStatus, setMermaidStatus] = useState<MermaidStatusSnapshot>({
    ready: false,
    stale: false,
  });
  const handleMermaidZoom = useCallback((action: MermaidZoomAction) => {
    setMermaidZoom((current) => getNextMermaidZoom(current, action));
  }, []);
  const handleMermaidStatusChange = useCallback((next: MermaidStatusSnapshot) => {
    setMermaidStatus((current) =>
      current.ready === next.ready && current.stale === next.stale ? current : next,
    );
  }, []);
  const mermaidExportRef = useRef<MermaidExportHandle | null>(null);
  const imageActionBusyRef = useRef(false);
  const [imageActionPending, setImageActionPending] = useState(false);
  const [fullscreenPayload, setFullscreenPayload] =
    useState<MermaidPreviewPayload | null>(null);
  const [copyStatus, setCopyStatus] = useState("");
  const copyRequest = useRef(0);
  useEffect(() => () => { copyRequest.current += 1; }, [text]);
  const performCopyCode = useCallback(async () => {
    const request = ++copyRequest.current;
    try {
      await (copyCode ? copyCode(text) : copyWebText(text));
      if (!copyCode && request === copyRequest.current) setCopyStatus(t("timeline.toolPill.copy.copied"));
    } catch {
      if (!copyCode && request === copyRequest.current) setCopyStatus(t("timeline.toolPill.copy.failed"));
    }
  }, [copyCode, text, t]);
  const handleCopy = useCallback(async (event: React.MouseEvent) => {
    event.stopPropagation();
    await performCopyCode();
  }, [performCopyCode]);
  const handleMermaidCopyImage = useCallback(async () => {
    const exporter = mermaidExportRef.current;
    if (!exporter || imageActionBusyRef.current) return;
    imageActionBusyRef.current = true;
    setImageActionPending(true);
    const request = ++copyRequest.current;
    try {
      const getBlob = () => exporter.toPngBlob();
      await (copyImage ? copyImage(getBlob) : copyPngBlobToClipboard(getBlob));
      if (!copyImage && request === copyRequest.current) {
        setCopyStatus(t("mermaid.action.copyImageSuccess"));
      }
    } catch {
      if (!copyImage && request === copyRequest.current) {
        setCopyStatus(t("mermaid.action.copyImageFailed"));
      }
    } finally {
      imageActionBusyRef.current = false;
      setImageActionPending(false);
    }
  }, [copyImage, t]);
  const handleMermaidDownloadImage = useCallback(async () => {
    const exporter = mermaidExportRef.current;
    if (!exporter || imageActionBusyRef.current) return;
    imageActionBusyRef.current = true;
    setImageActionPending(true);
    const request = ++copyRequest.current;
    try {
      const blob = await exporter.toPngBlob();
      if (saveImage) {
        await saveImage(blob, MERMAID_PNG_FILENAME);
      } else {
        downloadPngBlobInBrowser(blob, MERMAID_PNG_FILENAME);
        if (request === copyRequest.current) {
          setCopyStatus(t("mermaid.action.downloadSuccess"));
        }
      }
    } catch {
      if (!saveImage && request === copyRequest.current) {
        setCopyStatus(t("mermaid.action.downloadFailed"));
      }
    } finally {
      imageActionBusyRef.current = false;
      setImageActionPending(false);
    }
  }, [saveImage, t]);
  const mermaidMenuItems = useMemo<MenuProps["items"]>(() => [
    {
      key: "copy-code",
      icon: <MaterialIcon name="content_copy" />,
      label: t("mermaid.action.copyCode"),
    },
    {
      key: "copy-image",
      icon: <MaterialIcon name="content_copy" />,
      label: t("mermaid.action.copyImage"),
      disabled: !mermaidStatus.ready || imageActionPending,
    },
    {
      key: "download-image",
      icon: <MaterialIcon name="download" />,
      label: t("mermaid.action.downloadImage"),
      disabled: !mermaidStatus.ready || imageActionPending,
    },
  ], [imageActionPending, mermaidStatus.ready, t]);
  const handleMermaidMenuClick = useCallback<NonNullable<MenuProps["onClick"]>>(
    ({ key, domEvent }) => {
      domEvent.stopPropagation();
      if (key === "copy-code") {
        void performCopyCode();
      } else if (key === "copy-image") {
        void handleMermaidCopyImage();
      } else if (key === "download-image") {
        void handleMermaidDownloadImage();
      }
    },
    [handleMermaidCopyImage, handleMermaidDownloadImage, performCopyCode],
  );
  const handleMermaidFullscreen = useCallback(
    async (event: React.MouseEvent) => {
      event.stopPropagation();
      const exporter = mermaidExportRef.current;
      if (!exporter) return;
      let payload: MermaidPreviewPayload;
      try {
        payload = exporter.getPreviewPayload();
      } catch {
        return;
      }
      if (openMermaidPreview) {
        try {
          const handled = await openMermaidPreview(payload);
          if (handled) return;
        } catch {
          // Fall back to the in-page lightbox when host preview fails.
        }
      }
      setFullscreenPayload(payload);
    },
    [openMermaidPreview],
  );

  if (!block) {
    return <code {...rest}>{children}</code>;
  }

  return (
    <Flex vertical gap={10} className={styles.Block}>
      {showECharts ? (
        <MarkdownECharts code={text} streamStatus={streamStatus} diagramTheme={diagramTheme} />
      ) : null}
      {showMermaid ? (
        <MarkdownMermaid
          code={text}
          streamStatus={streamStatus}
          diagramTheme={diagramTheme}
          zoom={mermaidZoom}
          onZoomChange={handleMermaidZoom}
          showToolbar={false}
          onStatusChange={handleMermaidStatusChange}
          exportRef={mermaidExportRef}
        />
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
                {showMermaid && mermaidStatus.ready ? (
                  <MarkdownMermaidToolbar
                    zoom={mermaidZoom}
                    isStale={mermaidStatus.stale}
                    onZoom={handleMermaidZoom}
                    inline
                  />
                ) : null}
                {showMermaid ? (
                  <>
                    <Dropdown
                      trigger={["click"]}
                      placement="bottomRight"
                      menu={{
                        items: mermaidMenuItems,
                        onClick: handleMermaidMenuClick,
                      }}
                    >
                      <Tooltip title={t("mermaid.more.tooltip")}>
                        <UiButton
                          variant="ghost"
                          className="ui-icon-hover-24"
                          iconOnly
                          aria-label={t("mermaid.more.ariaLabel")}
                          onClick={(event) => event.stopPropagation()}
                        >
                          <MaterialIcon name="more_horiz" />
                        </UiButton>
                      </Tooltip>
                    </Dropdown>
                    <Tooltip title={t("mermaid.fullscreen.tooltip")}>
                      <UiButton
                        variant="ghost"
                        className="ui-icon-hover-24"
                        iconOnly
                        aria-label={t("mermaid.fullscreen.ariaLabel")}
                        disabled={!mermaidStatus.ready}
                        onClick={handleMermaidFullscreen}
                      >
                        <MaterialIcon name="expand_content" />
                      </UiButton>
                    </Tooltip>
                  </>
                ) : (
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
                )}
                {!copyCode && copyStatus && <span role="status">{copyStatus}</span>}
                {extraActions}
              </Flex>
            ),
          },
        ]}
      />
      {fullscreenPayload ? (
        <MermaidFullscreenModal
          payload={fullscreenPayload}
          onClose={() => setFullscreenPayload(null)}
        />
      ) : null}
    </Flex>
  );
};
