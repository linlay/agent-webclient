import type { TimelineNode } from './timelineState';

export interface VisionThumbnailEntry {
  dataUrl: string;
  width?: number;
  height?: number;
}

export type VisionThumbnailLookup = ReadonlyMap<string, VisionThumbnailEntry>;

export interface VisionRecognizedImage {
  index: number;
  name: string;
  url?: string;
  hostPath?: string;
  sha256?: string;
  thumbnailDataUrl?: string;
  thumbnailWidth?: number;
  thumbnailHeight?: number;
  mimeType?: string;
  sizeBytes?: number;
}

export interface VisionRecognizeRuntime {
  active: boolean;
  recovering?: boolean;
  terminal?: 'run.complete' | 'run.error' | 'run.cancel';
}

export type VisionRecognizeStatus =
  | 'preparing'
  | 'analyzing'
  | 'ocr'
  | 'recovering'
  | 'success'
  | 'failed'
  | 'canceled'
  | 'missing';

export interface VisionRecognizeDisplay {
  status: VisionRecognizeStatus;
  mode: 'analyzing' | 'ocr';
  profile: string;
  prompt: string;
  images: VisionRecognizedImage[];
  content: string;
  outputFormat: 'text' | 'json';
  truncated: boolean;
  errorText: string;
  busy: boolean;
}

function record(value: unknown): Record<string, unknown> | null {
  if (typeof value === 'string') {
    try {
      return record(JSON.parse(value));
    } catch {
      return null;
    }
  }
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function isPlainFileName(name: string): boolean {
  const trimmed = name.trim();
  if (!trimmed || trimmed === '.' || trimmed === '..') return false;
  return !trimmed.includes('/') && !trimmed.includes('\\');
}

function isAbsoluteHostPath(rawPath: string): boolean {
  const trimmed = rawPath.trim();
  if (!trimmed || trimmed.includes('\0')) return false;
  return trimmed.startsWith('/') || /^[a-zA-Z]:[\\/]/.test(trimmed);
}

function basename(rawPath: string): string {
  const parts = rawPath.trim().split(/[/\\]+/).filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : '';
}

function safeChatAliasUrl(rawPath: string): string | undefined {
  const trimmed = rawPath.trim();
  if (!trimmed.startsWith('@chat/')) return undefined;
  const rel = trimmed.slice('@chat/'.length);
  if (!rel || rel.includes('\\')) return undefined;
  const segments = rel.split('/');
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    return undefined;
  }
  return trimmed;
}

function parseThumbnail(value: unknown): VisionThumbnailEntry | undefined {
  const obj = record(value);
  if (!obj) return undefined;
  const dataUrl = typeof obj.dataUrl === 'string' ? obj.dataUrl.trim() : '';
  if (!/^data:image\/(?:jpeg|jpg|png|webp|gif);base64,/i.test(dataUrl)) {
    return undefined;
  }
  return {
    dataUrl,
    ...(typeof obj.width === 'number' && obj.width > 0 ? { width: obj.width } : {}),
    ...(typeof obj.height === 'number' && obj.height > 0 ? { height: obj.height } : {}),
  };
}

function extractErrorText(result: Record<string, unknown> | null, node: TimelineNode): string {
  if (typeof result?.message === 'string' && result.message.trim()) {
    return result.message.trim();
  }
  if (typeof result?.error === 'string' && result.error.trim()) {
    return result.error.trim();
  }
  return node.errorDetail?.message?.trim() || '';
}

export function isVisionRecognizeTool(node: TimelineNode): boolean {
  return node.kind === 'tool' && node.toolName?.trim() === 'vision_recognize';
}

/** Collects sha256 -> thumbnail entries across vision_recognize nodes for dedup reuse. */
export function collectVisionThumbnails(nodes: readonly TimelineNode[]): Map<string, VisionThumbnailEntry> {
  const map = new Map<string, VisionThumbnailEntry>();
  for (const node of nodes) {
    if (!isVisionRecognizeTool(node) || !node.result?.text) continue;
    const result = record(node.result.text);
    if (!Array.isArray(result?.images)) continue;
    for (const raw of result.images) {
      const item = record(raw);
      if (!item) continue;
      const sha256 = typeof item.sha256 === 'string' ? item.sha256.trim().toLowerCase() : '';
      if (!sha256 || map.has(sha256)) continue;
      const thumb = parseThumbnail(item.thumbnail);
      if (thumb) {
        map.set(sha256, thumb);
      }
    }
  }
  return map;
}

function parseArgsImages(args: Record<string, unknown> | null): VisionRecognizedImage[] {
  if (!Array.isArray(args?.images) || args.images.length === 0) {
    return [];
  }
  const images: VisionRecognizedImage[] = [];
  for (const [index, value] of args.images.slice(0, 8).entries()) {
    const item = record(value);
    if (!item) continue;
    const refName = typeof item.referenceName === 'string' ? item.referenceName.trim() : '';
    const rawFilePath = typeof item.filePath === 'string' ? item.filePath.trim() : '';
    let url: string | undefined;
    let hostPath: string | undefined;
    let name = `image-${index + 1}`;
    if (refName && isPlainFileName(refName)) {
      name = refName;
      url = `@chat/${refName}`;
    } else if (rawFilePath) {
      const aliasUrl = safeChatAliasUrl(rawFilePath);
      if (aliasUrl) {
        url = aliasUrl;
        name = basename(aliasUrl) || rawFilePath;
      } else {
        name = basename(rawFilePath) || name;
        if (isAbsoluteHostPath(rawFilePath)) {
          hostPath = rawFilePath;
        }
      }
    }
    images.push({ index, name, url, hostPath });
  }
  return images;
}

function parseVisionImages(
  rawImages: readonly unknown[],
  argsImages: readonly VisionRecognizedImage[],
  thumbnails?: VisionThumbnailLookup,
): VisionRecognizedImage[] {
  const images: VisionRecognizedImage[] = [];
  for (const [index, value] of rawImages.slice(0, 8).entries()) {
    const item = record(value);
    if (!item) continue;
    const rawFilePath = typeof item.filePath === 'string' ? item.filePath.trim() : '';
    const rawHostPath = typeof item.hostPath === 'string' ? item.hostPath.trim() : '';
    const resultUrl = typeof item.url === 'string' && item.url.trim() ? item.url.trim() : undefined;
    const url = resultUrl ?? safeChatAliasUrl(rawFilePath) ?? argsImages[index]?.url;
    const hostPath = isAbsoluteHostPath(rawHostPath)
      ? rawHostPath
      : isAbsoluteHostPath(rawFilePath)
        ? rawFilePath
        : argsImages[index]?.hostPath;
    const sha256 = typeof item.sha256 === 'string' && item.sha256.trim()
      ? item.sha256.trim().toLowerCase()
      : undefined;
    const thumbnail = parseThumbnail(item.thumbnail) ?? (sha256 ? thumbnails?.get(sha256) : undefined);
    const name =
      (typeof item.name === 'string' && item.name.trim()) ||
      (url ? basename(url) : '') ||
      (hostPath ? basename(hostPath) : '') ||
      (rawFilePath ? basename(rawFilePath) : '') ||
      `image-${index + 1}`;
    images.push({
      index,
      name,
      url,
      hostPath,
      sha256,
      ...(thumbnail
        ? {
            thumbnailDataUrl: thumbnail.dataUrl,
            thumbnailWidth: thumbnail.width,
            thumbnailHeight: thumbnail.height,
          }
        : {}),
      mimeType: typeof item.mimeType === 'string' ? item.mimeType : undefined,
      sizeBytes: typeof item.sizeBytes === 'number' ? item.sizeBytes : undefined,
    });
  }
  return images;
}

/**
 * Only the vision_recognize result and args contracts are interpreted;
 * external host paths are never substituted for @chat/ resource URLs.
 */
export function buildVisionRecognizeDisplay(
  node: TimelineNode,
  runtime: VisionRecognizeRuntime,
  thumbnails?: VisionThumbnailLookup,
): VisionRecognizeDisplay {
  const args = record(node.argsText);
  const result = record(node.result?.text);
  const rawProfile =
    typeof result?.profile === 'string' && result.profile.trim()
      ? result.profile.trim()
      : typeof args?.profile === 'string' && args.profile.trim()
        ? args.profile.trim()
        : 'general';
  const mode: 'analyzing' | 'ocr' = rawProfile.toLowerCase() === 'ocr' ? 'ocr' : 'analyzing';
  const prompt = typeof args?.prompt === 'string' ? args.prompt.trim() : '';

  const content = typeof result?.content === 'string' ? result.content.trim() : '';
  const outputFormat: 'text' | 'json' =
    result?.outputFormat === 'json' || args?.outputFormat === 'json' ? 'json' : 'text';
  const truncated = Boolean(result?.contentTruncated || result?.truncated);
  const resultImages = Array.isArray(result?.images) ? result.images : [];
  const hasResultImages = resultImages.length > 0;

  let status: VisionRecognizeStatus;
  if (node.status === 'canceled') {
    status = 'canceled';
  } else if (node.status === 'failed' || node.status === 'error' || result?.ok === false) {
    status = 'failed';
  } else if (node.result) {
    status = result?.ok === true || content || hasResultImages ? 'success' : 'missing';
  } else if (runtime.terminal === 'run.cancel') {
    status = 'canceled';
  } else if (runtime.terminal || !runtime.active) {
    status = 'missing';
  } else if (runtime.recovering) {
    status = 'recovering';
  } else {
    status = args ? mode : 'preparing';
  }

  const argsImages = parseArgsImages(args);
  const progressImages = Array.isArray(node.progressImages) ? node.progressImages : [];
  let images: VisionRecognizedImage[] = [];
  if (hasResultImages) {
    images = parseVisionImages(resultImages, argsImages, thumbnails);
  } else if (status === 'preparing' || status === 'analyzing' || status === 'ocr') {
    // Prefer live progress images (with thumbnails) streamed before the model
    // call; only fall back to argument images when no progress arrived yet.
    // Terminal results without images (e.g. image load failures) must not show
    // a thumbnail for a file that was never loaded.
    images = progressImages.length > 0
      ? parseVisionImages(progressImages, argsImages, thumbnails)
      : argsImages;
  }

  const errorText = status === 'failed' ? extractErrorText(result, node) : '';

  return {
    status,
    mode,
    profile: rawProfile,
    prompt,
    images,
    content,
    outputFormat,
    truncated,
    errorText,
    busy: ['preparing', 'analyzing', 'ocr'].includes(status),
  };
}
