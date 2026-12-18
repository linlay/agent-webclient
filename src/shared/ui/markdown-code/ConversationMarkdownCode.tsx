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
  ECHARTS_PNG_FILENAME,
  MERMAID_PNG_FILENAME,
  SVG_PNG_FILENAME,
  copyPngBlobToClipboard,
  type MermaidPreviewPayload,
} from "./mermaidExport";
import { MermaidFullscreenModal } from "./MermaidFullscreenModal";
import { MarkdownSvgPreview } from "./MarkdownSvgPreview";
import { MarkdownHtmlPreview, MarkdownHtmlReceiving } from "./MarkdownHtmlPreview";
import { isCompleteHtmlDocument } from "./htmlPreviewDocument";
import { MaterialIcon } from "../MaterialIcon";
import { UiButton } from "../UiButton";
import { useI18n } from "@/shared/i18n";
import { useMarkdownStreaming } from "../MarkdownStreamingContext";
import { copyWebText } from "@/shared/utils/webClipboard";
import { DiagramSaveContext } from "./DiagramSaveContext";
import styles from "./index.module.css";
import { useHighlightCode } from "./useHighlight";
import "./highlight-theme.css";

declare const __AI_CHAT_HOST_DIAGRAMS__: boolean | undefined;

const diagramsFromHost = typeof __AI_CHAT_HOST_DIAGRAMS__ !== "undefined" && __AI_CHAT_HOST_DIAGRAMS__;

type DiagramKind = "mermaid" | "echarts" | "svg";

const DIAGRAM_PNG_FILENAMES: Record<DiagramKind, string> = {
  mermaid: MERMAID_PNG_FILENAME,
  echarts: ECHARTS_PNG_FILENAME,
  svg: SVG_PNG_FILENAME,
};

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
  const showSvg = block && language === "svg";
  const diagramKind: DiagramKind | null = showMermaid
    ? "mermaid"
    : showECharts
      ? "echarts"
      : showSvg
        ? "svg"
        : null;
  // highlight.js escapes source text and emits only span wrappers.
  const highlightedHtml = useHighlightCode(text, language);
  const canPreviewHtml = htmlPreview && language === "html" && streamStatus === "done";
  const autoPreviewHtml = canPreviewHtml && isCompleteHtmlDocument(text);
  const receivingHtml = htmlPreview && language === "html" && streamStatus === "loading" && isStreaming;
  const svgPreviewSource = showSvg && streamStatus === "done" && text.trim() ? text : null;
  const [activeKey, setActiveKey] = useState<string | string[] | null>(null);
  const [diagramZoom, setDiagramZoom] = useState(MERMAID_ZOOM_DEFAULT);
  const [diagramStatus, setDiagramStatus] = useState<MermaidStatusSnapshot>({
    ready: false,
    stale: false,
  });
  const handleDiagramZoom = useCallback((action: MermaidZoomAction) => {
    setDiagramZoom((current) => getNextMermaidZoom(current, action));
  }, []);
  const handleDiagramStatusChange = useCallback((next: MermaidStatusSnapshot) => {
    setDiagramStatus((current) =>
      current.ready === next.ready && current.stale === next.stale ? current : next,
    );
  }, []);
  const diagramExportRef = useRef<MermaidExportHandle | null>(null);
  const imageActionBusyRef = useRef(false);
  const [imageActionPending, setImageActionPending] = useState(false);
  const [fullscreenPayload, setFullscreenPayload] =
    useState<MermaidPreviewPayload | null>(null);
  const [copyStatus, setCopyStatus] = useState("");
  const copyRequest = useRef(0);
  useEffect(() => () => { copyRequest.current += 1; }, [text]);
  useEffect(() => {
    setDiagramZoom(MERMAID_ZOOM_DEFAULT);
    setDiagramStatus({ ready: false, stale: false });
    diagramExportRef.current = null;
  }, [diagramKind]);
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
  const handleDiagramCopyImage = useCallback(async () => {
    const exporter = diagramExportRef.current;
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
  const saveDiagram = React.useContext(DiagramSaveContext);
  const handleDiagramDownloadImage = useCallback(async () => {
    const exporter = diagramExportRef.current;
    if (!exporter || imageActionBusyRef.current) return;
    imageActionBusyRef.current = true;
    setImageActionPending(true);
    const request = ++copyRequest.current;
    const filename = diagramKind ? DIAGRAM_PNG_FILENAMES[diagramKind] : MERMAID_PNG_FILENAME;
    try {
      const blob = await exporter.toPngBlob();
      if (saveImage) {
        await saveImage(blob, filename);
      } else {
        const outcome = await saveDiagram(blob, { filename });
        if (outcome.status !== "canceled" && request === copyRequest.current) {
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
  }, [diagramKind, saveDiagram, saveImage, t]);
  const diagramMenuItems = useMemo<MenuProps["items"]>(() => [
    {
      key: "copy-code",
      icon: <MaterialIcon name="content_copy" />,
      label: t("mermaid.action.copyCode"),
    },
    {
      key: "copy-image",
      icon: <MaterialIcon name="content_copy" />,
      label: t("mermaid.action.copyImage"),
      disabled: !diagramStatus.ready || imageActionPending,
    },
    {
      key: "download-image",
      icon: <MaterialIcon name="download" />,
      label: t("mermaid.action.downloadImage"),
      disabled: !diagramStatus.ready || imageActionPending,
    },
  ], [imageActionPending, diagramStatus.ready, t]);
  const handleDiagramMenuClick = useCallback<NonNullable<MenuProps["onClick"]>>(
    ({ key, domEvent }) => {
      domEvent.stopPropagation();
      if (key === "copy-code") {
        void performCopyCode();
      } else if (key === "copy-image") {
        void handleDiagramCopyImage();
      } else if (key === "download-image") {
        void handleDiagramDownloadImage();
      }
    },
    [handleDiagramCopyImage, handleDiagramDownloadImage, performCopyCode],
  );
  const handleDiagramFullscreen = useCallback(
    async (event: React.MouseEvent) => {
      event.stopPropagation();
      const exporter = diagramExportRef.current;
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
  const fullscreenAriaLabel =
    diagramKind === "mermaid"
      ? t("mermaid.fullscreen.ariaLabel")
      : t("chart.fullscreen.ariaLabel");

  if (!block) {
    return <code {...rest}>{children}</code>;
  }

  return (
    <Flex vertical gap={10} className={styles.Block}>
      {showECharts ? (
        <MarkdownECharts
          code={text}
          streamStatus={streamStatus}
          diagramTheme={diagramTheme}
          onStatusChange={handleDiagramStatusChange}
          exportRef={diagramExportRef}
        />
      ) : null}
      {showMermaid ? (
        <MarkdownMermaid
          code={text}
          streamStatus={streamStatus}
          diagramTheme={diagramTheme}
          zoom={diagramZoom}
          onZoomChange={handleDiagramZoom}
          showToolbar={false}
          onStatusChange={handleDiagramStatusChange}
          exportRef={diagramExportRef}
        />
      ) : null}
      {showSvg ? (
        <MarkdownSvgPreview
          source={svgPreviewSource}
          zoom={diagramZoom}
          diagramTheme={diagramTheme}
          onStatusChange={handleDiagramStatusChange}
          exportRef={diagramExportRef}
        />
      ) : null}
      {canPreviewHtml ? <MarkdownHtmlPreview code={text} autoStart={autoPreviewHtml} /> : null}
      {receivingHtml ? <MarkdownHtmlReceiving /> : null}
      <Collapse
        className={CODE_COLLAPSE_CLASS_NAME}
        activeKey={activeKey ?? (showECharts || showMermaid || (showSvg && diagramStatus.ready) || autoPreviewHtml || receivingHtml ? "" : language)}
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
                {diagramKind && diagramKind !== "echarts" && diagramStatus.ready ? (
                  <MarkdownMermaidToolbar
                    zoom={diagramZoom}
                    isStale={diagramStatus.stale}
                    onZoom={handleDiagramZoom}
                    variant={diagramKind === "mermaid" ? "mermaid" : "chart"}
                    inline
                  />
                ) : null}
                {diagramKind ? (
                  <>
                    <Dropdown
                      trigger={["click"]}
                      placement="bottomRight"
                      menu={{
                        items: diagramMenuItems,
                        onClick: handleDiagramMenuClick,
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
                        aria-label={fullscreenAriaLabel}
                        disabled={!diagramStatus.ready}
                        onClick={handleDiagramFullscreen}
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
