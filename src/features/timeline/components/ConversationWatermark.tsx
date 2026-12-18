import React, { useMemo } from "react";
import type { AgentWebclientUserInfo } from "@/shared/contracts/generated/agentWebclientBridge";
import { useCurrentChatUser } from "@/shared/hooks/useCurrentChatUser";
import styles from "./ConversationWatermark.module.css";

const MAX_WATERMARK_TEXT_LENGTH = 20;

export function shouldRenderConversationWatermark(
  surfaceMode: string,
  readOnly: boolean,
  hasChat: boolean,
): boolean {
  return hasChat && !readOnly && (surfaceMode === "main" || surfaceMode === "agent");
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function clampText(value: string): string {
  const normalized = value.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  const characters = Array.from(normalized);
  return characters.length > MAX_WATERMARK_TEXT_LENGTH
    ? `${characters.slice(0, MAX_WATERMARK_TEXT_LENGTH - 1).join("")}…`
    : normalized;
}

export function getWatermarkText(userInfo: AgentWebclientUserInfo): string {
  const sub = clampText(userInfo.sub);
  if (!sub) return "";
  const name = clampText(userInfo.name || "");
  if (!name || name === sub) return sub;
  return clampText(`${name} ${sub}`);
}

export function buildConversationWatermarkSvg(
  userInfo: AgentWebclientUserInfo,
): string {
  const text = getWatermarkText(userInfo);
  if (!text) return "";
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="260" height="180" viewBox="0 0 260 180">',
    '<g transform="rotate(-22 130 90)" fill="#7a7a7a" fill-opacity="0.16"',
    ' font-family="-apple-system, BlinkMacSystemFont, \'Segoe UI\', \'PingFang SC\', \'Microsoft YaHei\', sans-serif"',
    ' font-size="13" font-weight="500" text-anchor="middle">',
    `<text x="130" y="95">${escapeXml(text)}</text>`,
    "</g>",
    "</svg>",
  ].join("");
}

export function buildConversationWatermarkDataUri(
  userInfo: AgentWebclientUserInfo,
): string {
  const svg = buildConversationWatermarkSvg(userInfo);
  return svg
    ? `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}")`
    : "";
}

export const ConversationWatermark: React.FC = () => {
  const userInfo = useCurrentChatUser();
  const backgroundImage = useMemo(
    () => (userInfo ? buildConversationWatermarkDataUri(userInfo) : ""),
    [userInfo],
  );
  if (!backgroundImage) return null;
  return (
    <div
      className={styles.watermark}
      style={{ backgroundImage }}
      aria-hidden="true"
      data-conversation-watermark=""
    />
  );
};
