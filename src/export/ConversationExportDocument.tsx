import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Tooltip } from "antd";
import { ConversationPreview, type ConversationPreviewProps } from "@/features/conversation/components/ConversationPreview";
import { ConversationMarkdown, type ConversationMarkdownComponents, type ConversationMarkdownElementProps } from "@/shared/ui/ConversationMarkdown";
import { ConversationMarkdownCode, getMarkdownCodeLanguage, type ConversationMarkdownCodeProps } from "@/shared/ui/markdown-code/ConversationMarkdownCode";
import { AgentIcon } from "@/shared/icons/agent";
import type { MarkdownContentProps } from "@/features/viewers/components/MarkdownContent";
import { conversationExportMessages } from "@/shared/i18n/conversationExport";
import type { ConversationSnapshotV1, SnapshotAttachmentV1 } from "./conversationSnapshotV1";
import { snapshotV1PreviewData } from "./conversationSnapshotV1";
import type { PublicShareBrand } from "./publicShareBrand";
import { PublicShareAppEntry } from "./PublicShareAppEntry";
import { buildShareAttachmentLinks, conversationSharePath } from "./shareAttachmentLinks";
import { canonicalChatSourceRef, shareMediaKind } from "./shareResources";
import { ShareHtmlCodeBlock } from "./ShareHtmlCodeBlock";
import { ShareMediaPreview } from "./ShareMediaPreview";
import { ShareAttachmentViewer } from "./ShareAttachmentViewer";
import { MaterialIcon } from "@/shared/ui/MaterialIcon";
import styles from "./ConversationExportDocument.module.css";

export type ConversationExportDocumentProps = {
  snapshot: ConversationSnapshotV1;
  publicBrand?: PublicShareBrand | null;
  canReshare?: boolean;
};

type LinkProps = ConversationMarkdownElementProps<{ href?: string; title?: string }>;

export const ConversationExportDocument: React.FC<ConversationExportDocumentProps> = ({ snapshot, publicBrand, canReshare = false }) => {
  const copy = conversationExportMessages[snapshot.locale];
  const labels = copy.attachments;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  const previewTrigger = useRef<HTMLAnchorElement | null>(null);
  const selected = snapshot.attachments.find((attachment) => attachment.id === selectedId);
  const previewOpen = Boolean(selected);
  const sharePath = conversationSharePath(window.location.pathname);
  const attachmentLinks = useCallback((id: string) => buildShareAttachmentLinks(sharePath, id, window.location.origin), [sharePath]);
  const close = () => { setSelectedId(null); setExpanded(false); };
  useEffect(() => {
    if (!previewOpen) return;
    const trigger = previewTrigger.current;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setSelectedId(null); setExpanded(false); }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
  }, [previewOpen]);
  const data = useMemo(() => snapshotV1PreviewData(snapshot), [snapshot]);
  const assistantByRunId = useMemo(() => new Map(snapshot.turns.map((turn) =>
    [turn.runId, turn.assistant])), [snapshot.turns]);
  const agents = useMemo(() => snapshot.turns.flatMap((turn) => (turn.tasks || []).flatMap((task) =>
    (task.subAgentKey || task.taskAgentKey) ? [{ key: (task.subAgentKey || task.taskAgentKey)!, name: task.subAgentName || (task.subAgentKey || task.taskAgentKey)!,
      mode: task.subAgentMode, icon: { name: task.subAgentIconName, color: task.subAgentIconColor } }] : [])), [snapshot]);
  const attachments = useMemo(() => new Map(snapshot.attachments.map((attachment) =>
    [attachment.sourceRef, attachment])), [snapshot.attachments]);
  const publishedAttachments = snapshot.attachments.filter((attachment) =>
    /^artifacts\/[^/]+\/[^/]+$/u.test(attachment.sourceRef));
  const omissions = useMemo(() => new Map((snapshot.omittedResources ?? []).flatMap((item) =>
    item.sourceRef ? [[item.sourceRef, item] as const] : [])), [snapshot.omittedResources]);
  const findResource = useCallback((url: string | undefined) => attachments.get(canonicalChatSourceRef(url || "") || ""), [attachments]);
  const unavailable = useCallback((url: string | undefined) => {
    const omitted = omissions.get(canonicalChatSourceRef(url || "") || "");
    return omitted ? labels.omission[omitted.reason] : sharePath ? labels.notFound : labels.unavailable;
  }, [omissions, labels, sharePath]);
  const attachmentLink = useCallback((attachment: SnapshotAttachmentV1, children: React.ReactNode, props?: React.AnchorHTMLAttributes<HTMLAnchorElement>) => {
    const previewable = shareMediaKind(attachment.mimeType) !== "unsupported";
    const links = attachmentLinks(attachment.id);
    const route = previewable ? links.preview : links.download;
    if (!route) return <span key={attachment.id} className={props?.className} title={labels.unavailable}>{children}</span>;
    return <a key={attachment.id} {...props} href={route}
      onClick={previewable ? (event) => {
        event.preventDefault();
        previewTrigger.current = event.currentTarget;
        setSelectedId(attachment.id);
      } : undefined}>{children}</a>;
  }, [attachmentLinks, labels]);
  const renderInlineImage = useCallback((resource: SnapshotAttachmentV1) => attachmentLink(resource,
    <ShareMediaPreview attachment={resource} url={attachmentLinks(resource.id).preview} unavailable={labels.loadFailed} />,
    { className: styles.inlineImage }), [attachmentLink, attachmentLinks, labels.loadFailed]);
  const markdownComponents = useMemo<ConversationMarkdownComponents>(() => ({
      a: ({ href, children, domNode: _domNode, streamStatus: _streamStatus, ...rest }: LinkProps) => {
        const attachment = findResource(href);
        if (attachment) return attachmentLink(attachment, children, rest);
        if (!href || !/^https?:\/\//iu.test(href)) return <span title={unavailable(href)}>{children} — {unavailable(href)}</span>;
        return <a {...rest} href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
      },
      img: ({ src, alt }: ConversationMarkdownElementProps<{ src?: string; alt?: string }>) => {
        const resource = findResource(src);
        return resource && shareMediaKind(resource.mimeType) === "image"
          ? renderInlineImage(resource)
          : <span role="status">{alt || copy.image} — {unavailable(src)}</span>;
      },
  }), [attachmentLink, copy.image, findResource, renderInlineImage, unavailable]);
  const ExportMarkdownCode = useMemo(() => {
    const Code: React.FC<ConversationMarkdownCodeProps> = props => sharePath && props.block && getMarkdownCodeLanguage(props.lang) === "html"
      ? <ShareHtmlCodeBlock {...props} sharePath={sharePath} locale={snapshot.locale} />
      : <ConversationMarkdownCode {...props} htmlPreview={false} />;
    return Code;
  }, [sharePath, snapshot.locale]);
  const renderMarkdown = useCallback((props: MarkdownContentProps) => <ConversationMarkdown
    content={props.content} codeComponent={ExportMarkdownCode} components={markdownComponents}
  />, [markdownComponents, ExportMarkdownCode]);
  const renderRunHeader: NonNullable<ConversationPreviewProps["renderRunHeader"]> = (item) => {
    const assistant = assistantByRunId.get(item.runId || "");
    const interactive = Boolean(sharePath || publicBrand);
    const pointerScope = interactive ? "" : undefined;
    return <div className={styles.assistantIdentity} data-agent-identity={pointerScope} data-agent-pointer-enabled={pointerScope}>
      <AgentIcon interactive={interactive} type="agent" mode={assistant?.mode} icon={{ name: assistant?.iconName, color: assistant?.iconColor }}
        props={{ icon: { width: 24, height: 24 } }} />
      <strong>{assistant?.name?.trim() || copy.assistant}</strong>
    </div>;
  };
  return <main data-agent-pointer-disabled="" className={styles.page}>
    <header className={styles.header}><div className={styles.headerInner}>
      <h1 title={snapshot.title}>{snapshot.title}</h1>
    </div></header>
    <div className={`${styles.shell} ${publicBrand ? styles.shellWithBrand : ""}`}>
      <div className={styles.notice}>{copy.aiNotice}</div>
      <ConversationPreview data={data} agents={agents} viewportMode="document"
        ariaLabel={snapshot.title} renderMarkdown={renderMarkdown} renderRunHeader={renderRunHeader}
        renderAttachment={(attachment, options) => {
          const resource = findResource(attachment.url);
          if (!resource) return <span role="status">{attachment.name} — {unavailable(attachment.url)}</span>;
          return options.displayMode !== "file" && shareMediaKind(resource.mimeType) === "image"
            ? renderInlineImage(resource)
            : attachmentLink(resource, resource.name);
        }} />
      {publishedAttachments.length > 0 && <section className={styles.attachments} aria-label={labels.attachments}>
        <h2>{labels.attachments}</h2>
        {publishedAttachments.map((attachment) => attachmentLink(attachment, attachment.name))}
      </section>}
      {(snapshot.omittedResources?.length ?? 0) > 0 && <section className={styles.attachments} aria-label={labels.omitted}>
        <h2>{labels.omitted}</h2>
        <ul>{snapshot.omittedResources?.map((item, index) => <li key={item.id ?? index}>{item.name} — {labels.omission[item.reason]}</li>)}</ul>
      </section>}
      <footer className={styles.footer}>{copy.readOnly}</footer>
    </div>
    {publicBrand && <PublicShareAppEntry brand={publicBrand} locale={snapshot.locale}
      sharePath={canReshare ? sharePath : ""} hasAttachments={snapshot.attachments.length > 0} />}
    {selected && <div className={styles.previewBackdrop} data-share-scroll-lock="" role="presentation" onClick={close}>
      <aside className={`${styles.previewPanel} ${expanded ? styles.previewExpanded : ""}`} role="dialog" aria-modal="true" aria-label={selected.name}
        onClick={(event) => event.stopPropagation()}>
        <ShareAttachmentViewer attachments={snapshot.attachments} attachment={selected}
          omittedResources={snapshot.omittedResources} onSelect={setSelectedId} links={attachmentLinks(selected.id)} canReshare={canReshare} locale={snapshot.locale}>
          <Tooltip title={labels.openStandalone} trigger={["hover", "focus"]}>
            <a href={attachmentLinks(selected.id).page} target="_blank" rel="noopener noreferrer" aria-label={labels.openStandalone}>
              <MaterialIcon name="open_in_new" aria-hidden="true" />
            </a>
          </Tooltip>
          <Tooltip title={expanded ? labels.collapse : labels.expand} trigger={["hover", "focus"]}>
            <button className={styles.expandButton} type="button" aria-expanded={expanded}
              aria-label={expanded ? labels.collapse : labels.expand} onClick={() => setExpanded((value) => !value)}>
              <MaterialIcon name={expanded ? "collapse_content" : "expand_content"} aria-hidden="true" />
            </button>
          </Tooltip>
          <Tooltip title={labels.close} trigger={["hover", "focus"]}>
            <button type="button" onClick={close} aria-label={labels.close}>
              <MaterialIcon name="close" aria-hidden="true" />
            </button>
          </Tooltip>
        </ShareAttachmentViewer>
      </aside>
    </div>}
  </main>;
};
