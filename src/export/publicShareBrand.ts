import { isConversationExportBrandId } from "@/shared/utils/conversationExportBrand";
import defaultIcon from "./brand-icons/assistant-default.svg";

export interface PublicShareBrand {
  id: string;
  productName: string;
  openUrl: string;
  downloadPageUrl?: string;
}

const BRAND_META_NAME = "conversation-export-public-brand";
const LOCAL_BRAND_META_NAME = "conversation-export-local-brand";
const BRAND_FAVICON_ATTRIBUTE = "data-conversation-export-brand-favicon";

function validatedWebUrl(value: unknown): URL | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined;
  try {
    const parsed = new URL(value.trim());
    const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/gu, "");
    const loopback = hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1";
    if (parsed.username || parsed.password || (parsed.protocol !== "https:" && !(loopback && parsed.protocol === "http:"))) {
      return undefined;
    }
    return parsed;
  } catch {
    return undefined;
  }
}

export function readPublicShareBrand(): PublicShareBrand | null {
  if (window.location.protocol === "file:") return null;
  const raw = document.querySelector<HTMLMetaElement>(`meta[name="${BRAND_META_NAME}"]`)?.content;
  if (!raw) return null;
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return null; }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const brand = value as Record<string, unknown>;
  if (!isConversationExportBrandId(brand.id) ||
      typeof brand.productName !== "string" || !brand.productName.trim() ||
      brand.openScheme !== brand.id) return null;
  const downloadPageUrl = validatedWebUrl(brand.downloadPageUrl)?.href;
  return {
    id: brand.id,
    productName: brand.productName.trim(),
    openUrl: `${brand.openScheme}://open`,
    ...(downloadPageUrl ? { downloadPageUrl } : {}),
  };
}

export function readLocalExportBrandId(): string | null {
  const id = document
    .querySelector<HTMLMetaElement>(`meta[name="${LOCAL_BRAND_META_NAME}"]`)
    ?.content.trim();
  return isConversationExportBrandId(id) ? id : null;
}

export function publicShareBrandIcon(id: string): string {
  const runtime = document.querySelector<HTMLScriptElement>("script#conversation-export-runtime[src]");
  const src = validatedWebUrl(runtime?.src);
  if (!src || !isConversationExportBrandId(id)) return defaultIcon;
  if (!/^\/assets\/conversation-export\/(?:[a-f0-9]{64}|dev)\/runtime\.js$/u.test(src.pathname)) return defaultIcon;
  return `${src.origin}/assets/conversation-export/brand/${id}/icon.png`;
}

export function applyConversationExportFavicon(brandId: string | null): void {
  document.head.querySelector(`link[${BRAND_FAVICON_ATTRIBUTE}]`)?.remove();
  if (!isConversationExportBrandId(brandId)) return;

  const favicon = document.createElement("link");
  favicon.rel = "icon";
  favicon.type = "image/svg+xml";
  favicon.href = defaultIcon;
  favicon.setAttribute(BRAND_FAVICON_ATTRIBUTE, brandId);
  document.head.append(favicon);

  // Browsers do not consistently report failed favicon requests on <link>.
  const icon = publicShareBrandIcon(brandId);
  if (icon === defaultIcon) return;
  const image = new Image();
  image.onload = () => {
    favicon.type = "image/png";
    favicon.href = icon;
  };
  image.src = icon;
}
