import React, { useEffect, useRef, useState } from "react";
import { Modal, Tooltip } from "antd";
import type { TimelineNode } from "../lib/timelineState";
import {
  buildVisionRecognizeDisplay,
  type VisionRecognizeDisplay,
  type VisionRecognizeStatus,
  type VisionRecognizedImage,
} from "../lib/visionRecognizeDisplay";
import {
  AuthenticatedResourceBlobCache,
  withBlobMimeTypeFallback,
  type AuthenticatedResourceCacheState,
} from "@/shared/ui/authenticatedResourceUrl";
import { getAbsoluteResourceBlob, getResourceBlob } from "@/shared/data";
import { buildResourceViewerTarget } from "@/features/viewers/lib/viewerTarget";
import { resolveWorkspaceFileIntent } from "@/features/surfaces/lib/openTarget";
import { HOST_FILE_LINK_GLOBAL, type HostFileLinkBridge } from "@/shared/contracts/generated/agentWebclientBridge";
import { TimelineCollapse } from "@/shared/ui/TimelineCollapse";
import { useI18n } from "@/shared/i18n";
import { useAppMessage } from "@/shared/ui/useAppMessage";
import { MaterialIcon } from "@/shared/ui/MaterialIcon";
import { UiButton } from "@/shared/ui/UiButton";
import { notifyLocalLayoutToggle } from "@/shared/utils/localLayoutToggle";
import { formatToolDuration } from "../lib/timelineDuration";
import { useTimelineCopy, useTimelineInteraction } from "./TimelineInteractionContext";
import { formatToolArgumentsInline, JsonToTable } from "./ToolPill";
import "@/features/tools/components/ToolTimeline.module.css";
import styles from "./VisionRecognizeCard.module.css";

type LightboxState = {
  src: string;
  name: string;
  path: string;
  isObjectUrl: boolean;
};

function imageKey(image: VisionRecognizedImage): string {
  return `${image.index}:${image.url ?? ""}:${image.hostPath ?? ""}`;
}

const hostPathPreviewCache = new AuthenticatedResourceBlobCache();

export function clearVisionHostImagePreviewCacheForTest(): void {
  hostPathPreviewCache.clear();
}

function buildHostPathPreviewCacheKey(
  chatId: string,
  hostPath: string,
  settledRetry = false,
): string {
  const base = `host-abs\u0000${chatId}\u0000${hostPath}`;
  return settledRetry ? `${base}\u0000settled` : base;
}

interface InternalHostPathPreviewState extends AuthenticatedResourceCacheState {
  requestKey: string;
}

function getImmediateHostPathState(
  requestKey: string,
  canLoad: boolean,
): InternalHostPathPreviewState {
  if (!canLoad) {
    return { requestKey, url: "", loading: false, error: null };
  }
  const cached = hostPathPreviewCache.peek(requestKey);
  if (cached) {
    return { requestKey, ...cached };
  }
  return { requestKey, url: "", loading: true, error: null };
}

function useHostPathPreviewUrl(
  hostPath: string | undefined,
  chatId: string,
  options: {
    enabled: boolean;
    busy: boolean;
    status: VisionRecognizeStatus;
    mimeType?: string;
  },
): AuthenticatedResourceCacheState {
  const normalizedPath = String(hostPath || "").trim();
  const normalizedChatId = String(chatId || "").trim();
  const mimeType = String(options.mimeType || "").trim().toLowerCase();
  const canLoad =
    options.enabled &&
    Boolean(normalizedChatId) &&
    Boolean(normalizedPath) &&
    typeof URL.createObjectURL === "function";

  const baseKey = buildHostPathPreviewCacheKey(normalizedChatId, normalizedPath, false);
  const failedWhileBusyKeyRef = useRef<string | null>(null);
  const busyRef = useRef(options.busy);
  busyRef.current = options.busy;

  if (failedWhileBusyKeyRef.current !== null && failedWhileBusyKeyRef.current !== baseKey) {
    failedWhileBusyKeyRef.current = null;
  }
  const baseCached = canLoad ? hostPathPreviewCache.peek(baseKey) : null;
  if (options.busy && baseCached?.error) {
    failedWhileBusyKeyRef.current = baseKey;
  }

  const settledRetry =
    !options.busy &&
    options.status === "success" &&
    failedWhileBusyKeyRef.current === baseKey;
  const requestKey = buildHostPathPreviewCacheKey(
    normalizedChatId,
    normalizedPath,
    settledRetry,
  );

  const [state, setState] = useState<InternalHostPathPreviewState>(() =>
    getImmediateHostPathState(requestKey, canLoad),
  );

  useEffect(() => {
    if (!canLoad) {
      setState({ requestKey, url: "", loading: false, error: null });
      return;
    }

    const subscription = hostPathPreviewCache.acquire(requestKey, () =>
      getAbsoluteResourceBlob(normalizedPath, { chatId: normalizedChatId }).then((blob) =>
        withBlobMimeTypeFallback(blob, mimeType),
      ),
    );
    if (subscription.state.error && busyRef.current && !settledRetry) {
      failedWhileBusyKeyRef.current = baseKey;
    }
    const listener = (next: AuthenticatedResourceCacheState) => {
      if (next.error && busyRef.current && !settledRetry) {
        failedWhileBusyKeyRef.current = baseKey;
      }
      setState({ requestKey, ...next });
    };
    setState({ requestKey, ...subscription.state });
    subscription.subscribe(listener);

    return () => {
      subscription.unsubscribe(listener);
      subscription.release();
    };
  }, [baseKey, canLoad, mimeType, normalizedChatId, normalizedPath, requestKey, settledRetry]);

  return state.requestKey === requestKey
    ? state
    : getImmediateHostPathState(requestKey, canLoad);
}

function VisionHostImageRow({
  image,
  chatId,
  readOnly,
  busy,
  status,
  scanState,
  onOpen,
  openImageLabel,
}: {
  image: VisionRecognizedImage;
  chatId: string;
  readOnly: boolean;
  busy: boolean;
  status: VisionRecognizeStatus;
  scanState: "hidden" | "scanning" | "leaving";
  onOpen: (previewUrl: string) => void;
  openImageLabel: string;
}) {
  const preview = useHostPathPreviewUrl(image.hostPath, chatId, {
    enabled: !readOnly,
    busy,
    status,
    mimeType: image.mimeType,
  });
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    setBroken(false);
  }, [preview.url]);

  if (!preview.url || broken) {
    return null;
  }

  return (
    <div
      className={styles.imageRow}
      data-vision-image-index={image.index}
    >
      <div
        className={`${styles.tile} ${busy ? styles.tileBusy : ""}`}
        data-vision-image-state="ready"
      >
        <a
          href={image.hostPath}
          className={styles.thumbButton}
          aria-label={`${openImageLabel} ${image.name}`}
          onClick={(event) => {
            event.preventDefault();
            onOpen(preview.url);
          }}
        >
          <img
            src={preview.url}
            alt={image.name}
            onError={() => setBroken(true)}
          />
        </a>
        {scanState !== "hidden" && (
          <ScanOverlay index={image.index} leaving={scanState === "leaving"} />
        )}
      </div>
    </div>
  );
}

function statusMessage(
  display: VisionRecognizeDisplay,
  t: (key: string, params?: Record<string, string | number>) => string,
): string {
  switch (display.status) {
    // 成功态头部只留路径与状态点；失败态的状态文案放在折叠面板内，头部只留路径与红点。
    // 识别进行中只通过状态点和图片扫描动效表达，不显示文字。
    case "success":
    case "failed":
    case "preparing":
    case "analyzing":
    case "ocr":
      return "";
    case "recovering":
    case "canceled":
    case "missing":
      return t(`timeline.vision.${display.status}`);
  }
}

/** 识别中的激光扫描覆盖层：主题色扫描线、拖尾光晕、点亮网格与四角标。 */
function ScanOverlay({ index, leaving }: { index: number; leaving: boolean }) {
  return (
    <div
      className={`${styles.scanOverlay} ${leaving ? styles.scanOverlayLeaving : ""}`}
      data-vision-scan=""
      aria-hidden="true"
      // 多图错峰：负延迟保证首帧就在运动，最多三档相位避免节奏过乱。
      style={{ "--scan-delay": `${-(index % 3) * 0.45}s` } as React.CSSProperties}
    >
      <span className={styles.scanTrail} />
      <span className={styles.scanLine} />
      <span className={`${styles.scanCorner} ${styles.scanCornerTL}`} />
      <span className={`${styles.scanCorner} ${styles.scanCornerTR}`} />
      <span className={`${styles.scanCorner} ${styles.scanCornerBL}`} />
      <span className={`${styles.scanCorner} ${styles.scanCornerBR}`} />
    </div>
  );
}

/** 头部状态点沿用工具 pill 的配色与闪烁：识别中蓝色闪烁、成功绿色、失败/取消红色。 */
function statusDotState(status: VisionRecognizeStatus): string {
  switch (status) {
    case "preparing":
    case "analyzing":
    case "ocr":
    case "recovering":
      return "running";
    case "success":
      return "success";
    case "failed":
      return "failed";
    case "canceled":
      return "canceled";
    case "missing":
      return "pending";
  }
}

function VisionRecognizeCall({ node }: { node: TimelineNode }) {
  const { t } = useI18n();
  const message = useAppMessage();
  const copyText = useTimelineCopy();
  const interaction = useTimelineInteraction();
  const [lightbox, setLightbox] = useState<LightboxState | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [isWrap, setIsWrap] = useState(false);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");
  const activeObjectUrlRef = useRef<string | null>(null);
  const pathRef = useRef<HTMLElement | null>(null);
  const copyGenerationRef = useRef(0);
  const copyTimerRef = useRef<number | null>(null);
  const [pathOverflowing, setPathOverflowing] = useState(false);
  const [failedImages, setFailedImages] = useState<ReadonlySet<string>>(() => new Set());

  const revokeActiveObjectUrl = () => {
    if (activeObjectUrlRef.current && typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(activeObjectUrlRef.current);
    }
    activeObjectUrlRef.current = null;
  };

  useEffect(() => () => {
    copyGenerationRef.current += 1;
    if (copyTimerRef.current != null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
    revokeActiveObjectUrl();
  }, []);

  const closeLightbox = () => {
    revokeActiveObjectUrl();
    setLightbox(null);
  };

  const display = buildVisionRecognizeDisplay(
    node,
    interaction?.getRunStatus?.(node) ?? {
      active: interaction?.conversationActive ?? false,
    },
  );
  const label = statusMessage(display, t);
  const argsText = (node.argsText ?? "").trim();
  const resultText = (node.result?.text ?? "").trim();
  // simple 档不展示工具原始参数与结果代码块；详细档保持原有行为。
  const simpleDetail = interaction?.detailLevel === "simple";
  const showRawDetails = !simpleDetail && (argsText !== "" || resultText !== "");
  const durationText = formatToolDuration(node.durationMs, t);
  const rawCopyText = `${argsText ? formatToolArgumentsInline(argsText) : ""}${argsText && resultText ? "\n\n" : ""}${resultText}`;
  const hasHeaderActions = durationText !== "" || showRawDetails;
  const failureText =
    display.status === "failed"
      ? display.errorText || t("timeline.vision.failed")
      : "";
  // simple 档只有面板确有内容（如失败文案）时才可展开；详细档始终可展开。
  const panelExpandable = !simpleDetail || showRawDetails || failureText !== "";
  const isExpanded = panelExpandable && expanded;
  // 不可展开时右上角按钮永远不会出现，不必为它们预留宽度。
  const reserveHeaderActions = panelExpandable && hasHeaderActions;
  const toolLabel = t("timeline.vision.title");
  const firstImage = display.images[0];
  const primaryPath = firstImage ? firstImage.hostPath || firstImage.url || firstImage.name : "";
  const chatId = interaction?.surfaceContext?.chatId ?? "";
  const agentKey = interaction?.surfaceContext?.agentKey;
  const teamChat = interaction?.surfaceContext?.teamChat;
  const readOnly = Boolean(interaction?.readOnly);
  // 只保留可访问 url、已标记失败的 @chat 图片，以及非只读且有 chatId 的宿主路径（由子组件按需加载，loading/403/404 均隐藏）。
  const visibleImages = display.images.filter((image) => (
    failedImages.has(imageKey(image)) ||
    Boolean(image.url) ||
    (Boolean(image.hostPath) && !readOnly && Boolean(chatId))
  ));

  // 识别结束后扫描层多挂载 240ms 做退场淡出，避免覆盖层瞬间消失。
  const [scanState, setScanState] = useState<"hidden" | "scanning" | "leaving">(
    display.busy ? "scanning" : "hidden",
  );
  const scanTimerRef = useRef<number | null>(null);
  const wasBusyRef = useRef(display.busy);

  useEffect(() => {
    const wasBusy = wasBusyRef.current;
    wasBusyRef.current = display.busy;
    if (display.busy) {
      if (scanTimerRef.current != null) {
        window.clearTimeout(scanTimerRef.current);
        scanTimerRef.current = null;
      }
      setScanState("scanning");
      return;
    }
    // 初始即非识别中时不挂载扫描层，只在识别结束的那一刻进入退场。
    if (!wasBusy) return;
    setScanState("leaving");
    scanTimerRef.current = window.setTimeout(() => {
      scanTimerRef.current = null;
      setScanState("hidden");
    }, 240);
    return () => {
      if (scanTimerRef.current != null) {
        window.clearTimeout(scanTimerRef.current);
        scanTimerRef.current = null;
      }
    };
  }, [display.busy]);

  // 路径溢出省略时才提供 hover Tooltip，避免未截断时多余提示。
  useEffect(() => {
    const element = pathRef.current;
    if (!element) {
      setPathOverflowing(false);
      return;
    }
    const measure = () => {
      setPathOverflowing(element.scrollWidth > element.clientWidth + 1);
    };
    measure();
    window.addEventListener("resize", measure);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(element);
    return () => {
      window.removeEventListener("resize", measure);
      observer?.disconnect();
    };
  }, [firstImage, primaryPath]);

  const markImageFailed = (key: string) => {
    setFailedImages((current) => {
      if (current.has(key)) return current;
      const next = new Set(current);
      next.add(key);
      return next;
    });
  };

  const handleOpenImage = async (image: VisionRecognizedImage, cachedPreviewUrl?: string) => {
    const displayPath = image.url || image.hostPath || image.name;
    if (image.url && chatId) {
      try {
        const blob = await getResourceBlob(image.url, { chatId, teamChat });
        if (!interaction?.readOnly && interaction?.openTarget) {
          const resourceTarget = buildResourceViewerTarget({
            name: image.name,
            url: image.url,
            mimeType: image.mimeType,
            sizeBytes: image.sizeBytes,
            contentKind: "image",
          });
          if (resourceTarget) {
            interaction.openTarget({
              version: 1,
              kind: "resource",
              chatId,
              agentKey,
              file: image.url,
              resourceTarget,
            });
            return;
          }
        }
        if (typeof URL.createObjectURL === "function") {
          revokeActiveObjectUrl();
          const objectUrl = URL.createObjectURL(blob);
          activeObjectUrlRef.current = objectUrl;
          setLightbox({
            src: objectUrl,
            name: image.name,
            path: displayPath,
            isObjectUrl: true,
          });
        }
        return;
      } catch {
        void message.warning(t("timeline.vision.originalMissing"));
        markImageFailed(imageKey(image));
        return;
      }
    }

    if (image.hostPath && chatId) {
      const trimmedAgentKey = String(agentKey || "").trim();
      if (!readOnly && trimmedAgentKey) {
        if (
          !teamChat &&
          !chatId.startsWith("~") &&
          !trimmedAgentKey.startsWith("~") &&
          typeof window !== "undefined" &&
          /^(?:\/(?!\/)|[a-z]:[\\/])/iu.test(image.hostPath)
        ) {
          const bridge = (window as Window & { [HOST_FILE_LINK_GLOBAL]?: HostFileLinkBridge })[HOST_FILE_LINK_GLOBAL];
          if (typeof bridge?.open === "function") {
            try {
              if (await bridge.open(image.hostPath, chatId, trimmedAgentKey)) {
                return;
              }
            } catch {
              // Fall through to workspace-file intent or lightbox fallback.
            }
          }
        }
        if (interaction?.openTarget) {
          try {
            const resolvedIntent = await resolveWorkspaceFileIntent({
              version: 1,
              kind: "file",
              agentKey: trimmedAgentKey,
              path: image.hostPath,
              title: image.name,
            });
            if (
              resolvedIntent.kind === "file" &&
              resolvedIntent.path &&
              !resolvedIntent.path.startsWith("/") &&
              !/^[a-zA-Z]:[\\/]/.test(resolvedIntent.path)
            ) {
              interaction.openTarget(resolvedIntent);
              return;
            }
          } catch {
            // Fall through to lightbox fallback (e.g. @temp or outside-workspace hostPath).
          }
        }
      }
      const settledKey = buildHostPathPreviewCacheKey(chatId, image.hostPath, true);
      const baseKey = buildHostPathPreviewCacheKey(chatId, image.hostPath, false);
      const cachedUrl =
        cachedPreviewUrl ||
        hostPathPreviewCache.peek(settledKey)?.url ||
        hostPathPreviewCache.peek(baseKey)?.url ||
        "";
      if (cachedUrl) {
        revokeActiveObjectUrl();
        setLightbox({
          src: cachedUrl,
          name: image.name,
          path: displayPath,
          isObjectUrl: false,
        });
        return;
      }
      try {
        const blob = await getAbsoluteResourceBlob(image.hostPath, { chatId });
        if (typeof URL.createObjectURL === "function") {
          revokeActiveObjectUrl();
          const objectUrl = URL.createObjectURL(blob);
          activeObjectUrlRef.current = objectUrl;
          setLightbox({
            src: objectUrl,
            name: image.name,
            path: displayPath,
            isObjectUrl: true,
          });
        }
        return;
      } catch {
        void message.warning(t("timeline.vision.originalMissing"));
        return;
      }
    }
  };

  const flashCopyState = (next: "copied" | "error") => {
    if (copyTimerRef.current != null) {
      window.clearTimeout(copyTimerRef.current);
    }
    setCopyState(next);
    copyTimerRef.current = window.setTimeout(() => {
      copyTimerRef.current = null;
      setCopyState("idle");
    }, 1600);
  };

  const handleCopyDetails = async () => {
    const generation = copyGenerationRef.current;
    try {
      await copyText(rawCopyText);
      if (generation === copyGenerationRef.current) flashCopyState("copied");
    } catch {
      if (generation === copyGenerationRef.current) flashCopyState("error");
    }
  };

  const copyLabel =
    copyState === "copied"
      ? t("timeline.toolPill.copy.copied")
      : copyState === "error"
        ? t("timeline.toolPill.copy.failed")
        : t("timeline.toolPill.copy.action");

  return (
    <div
      className={styles.call}
      data-tool-id={node.toolId || node.id}
      data-vision-status={display.status}
    >
      {isExpanded && hasHeaderActions && (
        <div className={styles.headerActions} data-vision-actions="">
          {durationText && (
            <span className={styles.headerDuration} data-vision-duration="">
              {durationText}
            </span>
          )}
          {showRawDetails && (
            <Tooltip
              title={
                isWrap
                  ? t("timeline.toolPill.wrap.disable")
                  : t("timeline.toolPill.wrap.enable")
              }
            >
              <UiButton
                className="ui-icon-hover-20"
                variant="ghost"
                size="sm"
                iconOnly
                data-vision-wrap-toggle=""
                aria-label={
                  isWrap
                    ? t("timeline.toolPill.wrap.disable")
                    : t("timeline.toolPill.wrap.enable")
                }
                onClick={() => {
                  notifyLocalLayoutToggle();
                  setIsWrap((current) => !current);
                }}
              >
                <MaterialIcon name={isWrap ? "format_text_wrap" : "format_text_overflow"} />
              </UiButton>
            </Tooltip>
          )}
          {showRawDetails && (
            <Tooltip title={copyLabel}>
              <UiButton
                className="ui-icon-hover-20"
                variant="ghost"
                size="sm"
                iconOnly
                aria-label={copyLabel}
                data-vision-copy-details=""
                data-copy-state={copyState}
                onClick={() => void handleCopyDetails()}
              >
                <MaterialIcon name={copyState === "copied" ? "check" : "content_copy"} />
              </UiButton>
            </Tooltip>
          )}
        </div>
      )}
      <TimelineCollapse
        expanded={isExpanded}
        expandable={panelExpandable}
        onExpand={setExpanded}
        className={[
          styles.collapse,
          // 空间始终预留，展开出现右上角按钮时路径宽度与截断保持稳定。
          reserveHeaderActions ? styles.collapseWithActions : "",
          reserveHeaderActions && durationText ? styles.collapseWithDuration : "",
          panelExpandable ? "" : styles.collapseStatic,
        ].filter(Boolean).join(" ")}
        label={
          <span className={styles.header}>
            <span className={styles.toolLabel} title={toolLabel}>
              {toolLabel}
            </span>
            {label && (
              <span
                className={styles.statusText}
                role="status"
                aria-busy={display.busy}
              >
                {label}
              </span>
            )}
            <span
              className="tool-status-dot"
              data-tool-status={statusDotState(display.status)}
            />
            {display.status !== "failed" && firstImage && primaryPath && (
              <Tooltip
                title={pathOverflowing ? primaryPath : ""}
                overlayClassName={styles.pathTooltip}
              >
                {!firstImage.url && !firstImage.hostPath ? (
                  <span ref={pathRef as React.RefObject<HTMLSpanElement>} className={styles.filePathText} dir="ltr">
                    {primaryPath}
                  </span>
                ) : !firstImage.url && firstImage.hostPath ? (
                  <a
                    ref={pathRef as React.RefObject<HTMLAnchorElement>}
                    href={firstImage.hostPath}
                    className={styles.filePath}
                    data-vision-open-path=""
                    data-vision-path-overflow={pathOverflowing ? "true" : "false"}
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      void handleOpenImage(firstImage);
                    }}
                  >
                    <span className={styles.filePathText} dir="ltr">
                      {primaryPath}
                    </span>
                  </a>
                ) : (
                  <button
                    ref={pathRef as React.RefObject<HTMLButtonElement>}
                    type="button"
                    className={styles.filePath}
                    data-vision-open-path=""
                    data-vision-path-overflow={pathOverflowing ? "true" : "false"}
                    onClick={(event) => {
                      event.stopPropagation();
                      void handleOpenImage(firstImage);
                    }}
                  >
                    <span className={styles.filePathText} dir="ltr">
                      {primaryPath}
                    </span>
                  </button>
                )}
              </Tooltip>
            )}
          </span>
        }
      >
        <div className={styles.panel}>
          {showRawDetails && (
            <div className={`${styles.rawDetails} tool-call-card`} data-vision-tool-details="">
              <div className="tool-call-body">
                <code
                  className={`${styles.rawCode} tool-call-result`}
                  style={{ whiteSpace: isWrap ? "pre-wrap" : "nowrap" }}
                >
                  {argsText && <JsonToTable className="input" text={argsText} />}
                  {resultText && <span>{resultText}</span>}
                </code>
              </div>
            </div>
          )}

          {failureText && (
            <p className={styles.errorText} data-vision-error="">
              {failureText}
            </p>
          )}
        </div>
      </TimelineCollapse>

      {visibleImages.length > 0 ? (
        <div className={styles.imageList}>
          {visibleImages.map((image) => {
            const key = imageKey(image);
            const failed = failedImages.has(key);
            if (!failed && !image.url && image.hostPath) {
              return (
                <VisionHostImageRow
                  key={`${node.toolId || node.id}:item:${image.index}`}
                  image={image}
                  chatId={chatId}
                  readOnly={readOnly}
                  busy={display.busy}
                  status={display.status}
                  scanState={scanState}
                  openImageLabel={t("timeline.vision.openImage")}
                  onOpen={(previewUrl) => void handleOpenImage(image, previewUrl)}
                />
              );
            }
            return (
              <div
                key={`${node.toolId || node.id}:item:${image.index}`}
                className={styles.imageRow}
                data-vision-image-index={image.index}
              >
                {failed ? (
                  <div className={`${styles.tile} ${styles.tileMessage}`} data-vision-image-state="missing">
                    <div className={styles.placeholderTile}>
                      <MaterialIcon name="image" />
                      <span>{t("timeline.vision.originalMissing")}</span>
                    </div>
                  </div>
                ) : image.url ? (
                  <div
                    className={`${styles.tile} ${display.busy ? styles.tileBusy : ""}`}
                    data-vision-image-state="ready"
                  >
                    {interaction?.renderAttachment?.(
                      {
                        name: image.name,
                        url: image.url,
                        mimeType: image.mimeType,
                        size: image.sizeBytes,
                      },
                      { displayMode: "preview" },
                    ) ?? (
                      <div className={styles.placeholderTile}>
                        <MaterialIcon name="image" />
                        <span className={styles.fileChipName}>{image.name}</span>
                      </div>
                    )}
                    {scanState !== "hidden" && (
                      <ScanOverlay index={image.index} leaving={scanState === "leaving"} />
                    )}
                  </div>
                ) : null}

              </div>
            );
          })}
        </div>
      ) : null}

      <Modal
        open={Boolean(lightbox)}
        onCancel={closeLightbox}
        footer={null}
        title={lightbox?.name || t("timeline.vision.title")}
        width={640}
        destroyOnHidden
      >
        {lightbox && (
          <div className={styles.lightboxBody}>
            <img
              className={styles.lightboxImage}
              src={lightbox.src}
              alt={lightbox.name}
            />
            {lightbox.path && <p className={styles.lightboxPath}>{lightbox.path}</p>}
          </div>
        )}
      </Modal>
    </div>
  );
}

export function VisionRecognizeCard({ nodes }: { nodes: TimelineNode[] }) {
  const { t } = useI18n();
  return (
    <section className={styles.root} aria-label={t("timeline.vision.title")}>
      {nodes.map((node) => (
        <VisionRecognizeCall key={node.id} node={node} />
      ))}
    </section>
  );
}
