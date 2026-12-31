/** @jest-environment jsdom */
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { TimelineAttachmentView } from './TimelineAttachmentView';
import {
  VisionRecognizeCard,
  clearVisionHostImagePreviewCacheForTest,
} from './VisionRecognizeCard';
import { TimelineInteractionProvider } from './TimelineInteractionContext';
import type { TimelineNode } from '../lib/timelineState';
import { resolveWorkspaceFileIntent } from '@/features/surfaces/lib/openTarget';
import { ApiError } from '@/shared/data/api/http';
import { HOST_FILE_LINK_GLOBAL, type HostFileLinkBridge } from '@/shared/contracts/generated/agentWebclientBridge';

jest.mock('@/app/state/AppContext', () => ({ useAppState: () => ({ chatId: 'owner', chats: [] }) }));
const mockOpen = jest.fn();
const mockGetResourceBlob = jest.fn();
const mockGetAbsoluteResourceBlob = jest.fn();
const mockGetAgentFile = jest.fn();
const mockWarning = jest.fn();
const mockSuccess = jest.fn();
const mockResource = jest.fn((url: string, _chatId: string, _options: unknown) => ({ url, loading: false, error: null }));

jest.mock('@/features/surfaces/hooks/useOpenTarget', () => ({
  ...jest.requireActual('@/features/surfaces/hooks/useOpenTarget'),
  useOpenTarget: () => mockOpen,
}));
jest.mock('@/shared/ui/useAuthenticatedResourceUrl', () => ({
  useAuthenticatedResourceUrl: (url: string, chatId: string, options: unknown) => mockResource(url, chatId, options),
}));
jest.mock('@/shared/ui/useAppMessage', () => ({
  useAppMessage: () => ({ error: jest.fn(), warning: mockWarning, success: mockSuccess }),
}));
jest.mock('@/shared/data/desktop/desktopContextMenu', () => ({ useDesktopContextMenuTarget: () => null }));
jest.mock('@/shared/data', () => ({
  ...jest.requireActual('@/shared/data'),
  getResourceBlob: (...args: unknown[]) => mockGetResourceBlob(...args),
  getAbsoluteResourceBlob: (...args: unknown[]) => mockGetAbsoluteResourceBlob(...args),
  getAgentFile: (...args: unknown[]) => mockGetAgentFile(...args),
}));

let container: HTMLDivElement;
let root: Root;

function render(calls: TimelineNode[], active = true, chatId = 'owner', extra: Record<string, unknown> = {}) {
  act(() => {
    root.render(
      React.createElement(
        TimelineInteractionProvider,
        {
          value: {
            conversationActive: active,
            surfaceContext: { chatId },
            openTarget: mockOpen,
            vision: { getResourceBlob: mockGetResourceBlob, getAbsoluteResourceBlob: mockGetAbsoluteResourceBlob, resolveWorkspaceFileIntent, warning: mockWarning },
            renderAttachment: (attachment, options) =>
              React.createElement(TimelineAttachmentView, {
                attachment,
                options,
                surfaceContext: { chatId },
                openTarget: mockOpen,
              }),
            ...extra,
          },
        },
        React.createElement(VisionRecognizeCard, { nodes: calls }),
      ),
    );
  });
}

function panelHeader(): HTMLElement {
  const header = container.querySelector<HTMLElement>('.ant-collapse-header');
  if (!header) throw new Error('collapse header is missing');
  return header;
}

function expandPanel() {
  act(() => panelHeader().click());
}

let originalCreateObjectURL: typeof URL.createObjectURL | undefined;
let originalRevokeObjectURL: typeof URL.revokeObjectURL | undefined;
let originalHostFileLinkBridge: HostFileLinkBridge | undefined;
let objectUrlCounter = 0;

async function flushPromises() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  clearVisionHostImagePreviewCacheForTest();
  objectUrlCounter = 0;
  originalHostFileLinkBridge = (window as Window & { [HOST_FILE_LINK_GLOBAL]?: HostFileLinkBridge })[HOST_FILE_LINK_GLOBAL];
  delete (window as Window & { [HOST_FILE_LINK_GLOBAL]?: HostFileLinkBridge })[HOST_FILE_LINK_GLOBAL];
  originalCreateObjectURL = URL.createObjectURL;
  originalRevokeObjectURL = URL.revokeObjectURL;
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    writable: true,
    value: jest.fn(() => `blob:mock-${++objectUrlCounter}`),
  });
  Object.defineProperty(URL, 'revokeObjectURL', {
    configurable: true,
    writable: true,
    value: jest.fn(),
  });
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  mockOpen.mockClear();
  mockResource.mockClear();
  mockGetResourceBlob.mockReset();
  mockGetAbsoluteResourceBlob.mockReset();
  mockGetAbsoluteResourceBlob.mockRejectedValue(new ApiError('forbidden', { status: 403 }));
  mockGetAgentFile.mockReset();
  mockGetAgentFile.mockRejectedValue(new ApiError('forbidden', { status: 403 }));
  mockWarning.mockClear();
  mockSuccess.mockClear();
});

afterEach(() => {
  act(() => root.unmount());
  clearVisionHostImagePreviewCacheForTest();
  container.remove();
  if (originalHostFileLinkBridge === undefined) {
    delete (window as Window & { [HOST_FILE_LINK_GLOBAL]?: HostFileLinkBridge })[HOST_FILE_LINK_GLOBAL];
  } else {
    (window as Window & { [HOST_FILE_LINK_GLOBAL]?: HostFileLinkBridge })[HOST_FILE_LINK_GLOBAL] = originalHostFileLinkBridge;
  }
  if (originalCreateObjectURL === undefined) {
    delete (URL as { createObjectURL?: unknown }).createObjectURL;
  } else {
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: originalCreateObjectURL,
    });
  }
  if (originalRevokeObjectURL === undefined) {
    delete (URL as { revokeObjectURL?: unknown }).revokeObjectURL;
  } else {
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: originalRevokeObjectURL,
    });
  }
});

const runningCall: TimelineNode = {
  id: 'v1',
  toolId: 'v1',
  kind: 'tool',
  toolName: 'vision_recognize',
  runId: 'run-1',
  ts: 1,
  argsText: JSON.stringify({
    images: [{ filePath: '@chat/demo.png' }, { filePath: '/private/outside.png' }],
    prompt: 'describe',
  }),
};

it('does not fetch a root file while a bare name is unresolved', async () => {
  render([{ ...runningCall, argsText: JSON.stringify({ images: [{ referenceName: 'demo.png' }] }) }], true);
  await flushPromises();
  expect(panelHeader().textContent).toContain('demo.png');
  expect(container.querySelector('[data-vision-open-path]')).toBeNull();
  expect(mockGetResourceBlob).not.toHaveBeenCalled();
});

it('shows tool name, status, dot and clickable path in the header and keeps details collapsed by default', async () => {
  render([runningCall], true);
  expect(container.querySelector('[data-vision-status="analyzing"]')).not.toBeNull();

  const header = panelHeader();
  expect(header.getAttribute('aria-expanded')).toBe('false');
  expect(header.textContent).toContain('Read image');
  expect(header.textContent).toContain('@chat/demo.png');
  const pathButton = container.querySelector<HTMLButtonElement>('[data-vision-open-path]')!;
  expect(pathButton.textContent).toBe('@chat/demo.png');
  // 识别进行中不展示文字状态，只保留状态点与图片扫描动效。
  expect(container.querySelector('[role="status"]')).toBeNull();
  expect(container.textContent).not.toContain('Analyzing image');
  expect(container.querySelector('.tool-status-dot')?.getAttribute('data-tool-status')).toBe('running');
  // 路径在状态点右边。
  const dot = container.querySelector('.tool-status-dot')!;
  expect(dot.compareDocumentPosition(pathButton) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  // 点击路径不触发折叠面板展开。
  mockGetResourceBlob.mockResolvedValue({} as Blob);
  await act(async () => { pathButton.click(); });
  expect(header.getAttribute('aria-expanded')).toBe('false');

  // 图片行在折叠面板外常驻展示，不依赖展开；路径行已移除。
  expect(container.querySelector('[data-vision-image-index="0"]')).not.toBeNull();
  await flushPromises();
  expect(container.querySelector('[data-vision-image-index="1"]')).toBeNull();
  expect(mockResource).toHaveBeenCalledWith('@chat/demo.png', 'owner', expect.anything());
  expect(container.querySelector('[data-vision-copy-path]')).toBeNull();
  expect(container.querySelector('[data-vision-reveal-path]')).toBeNull();
  // 原始参数与结果代码块仍在折叠面板内，折叠时不渲染。
  expect(container.querySelector('[data-vision-tool-details]')).toBeNull();

  expandPanel();
  expect(header.getAttribute('aria-expanded')).toBe('true');
  expect(container.querySelector('[data-vision-tool-details]')).not.toBeNull();
  expect(container.querySelector('[data-vision-image-index="0"]')).not.toBeNull();
  expect(mockResource).toHaveBeenCalledWith('@chat/demo.png', 'owner', expect.anything());
  expect(container.textContent).toContain('/private/outside.png');
});

it('hides the raw parameter block and locks the panel in simple detail', () => {
  const done: TimelineNode = {
    ...runningCall,
    status: 'success',
    durationMs: 42,
    result: {
      text: JSON.stringify({
        ok: true,
        content: '{"label":"cat"}',
        images: [{ name: 'demo.png', url: '@chat/demo.png' }],
      }),
      isCode: true,
    },
  };

  render([done], false, 'owner', { detailLevel: 'simple' });
  const header = panelHeader();
  expect(header.getAttribute('aria-expanded')).toBe('false');
  // simple 档不渲染参数与结果代码块，也不出箭头。
  expect(container.querySelector('[data-vision-tool-details]')).toBeNull();
  expect(container.querySelector('.ant-collapse-arrow')).toBeNull();

  expandPanel();
  expect(header.getAttribute('aria-expanded')).toBe('false');
  expect(container.querySelector('[data-vision-tool-details]')).toBeNull();
  expect(container.querySelector('[data-vision-actions]')).toBeNull();
  expect(container.textContent).not.toContain('{"label":"cat"}');
  // 图片行在折叠面板外常驻展示，不受 simple 档影响。
  expect(container.querySelector('[data-vision-image-index="0"]')).not.toBeNull();
});

it('keeps the failure text expandable without the raw block in simple detail', () => {
  const failed: TimelineNode = {
    ...runningCall,
    id: 'v-simple-failed',
    status: 'failed',
    result: {
      text: JSON.stringify({ ok: false, message: 'vision model failed' }),
      isCode: true,
    },
  };

  render([failed], false, 'owner', { detailLevel: 'simple' });
  expect(container.querySelector('[data-vision-error]')).toBeNull();

  expandPanel();
  expect(panelHeader().getAttribute('aria-expanded')).toBe('true');
  expect(container.querySelector('[data-vision-error]')?.textContent).toBe('vision model failed');
  expect(container.querySelector('[data-vision-tool-details]')).toBeNull();
});

it('previews chat-scoped argument images with scan overlay while recognition is still running', () => {
  render([runningCall], true);
  expect(container.querySelector('[data-vision-status="analyzing"]')).not.toBeNull();
  const tile = container.querySelector('[data-vision-image-index="0"] [data-vision-image-state="ready"]');
  expect(tile).not.toBeNull();
  expect(tile?.querySelector('[data-vision-scan]')).not.toBeNull();
  expect(mockResource).toHaveBeenCalledWith('@chat/demo.png', 'owner', expect.anything());
});

it('offers the path tooltip only when the header path overflows', () => {
  render([runningCall], true);
  const pathButton = container.querySelector<HTMLButtonElement>('[data-vision-open-path]')!;
  expect(pathButton.getAttribute('data-vision-path-overflow')).toBe('false');

  Object.defineProperty(pathButton, 'scrollWidth', { configurable: true, value: 400 });
  Object.defineProperty(pathButton, 'clientWidth', { configurable: true, value: 120 });
  act(() => {
    window.dispatchEvent(new Event('resize'));
  });
  expect(pathButton.getAttribute('data-vision-path-overflow')).toBe('true');
});

it('keeps the recognition result hidden on success', async () => {
  const done: TimelineNode = {
    ...runningCall,
    status: 'success',
    result: {
      text: JSON.stringify({
        ok: true,
        outputFormat: 'json',
        content: '{"label":"cat"}',
        contentTruncated: true,
        images: [
          {
            name: 'demo.png',
            url: '@chat/demo.png',
            hostPath: '/Users/alice/chats/owner/demo.png',
            sha256: 'sha-1',
            mimeType: 'image/png',
            sizeBytes: 128,
          },
          {
            name: 'outside.png',
            filePath: '/private/outside.png',
            hostPath: '/private/outside.png',
            sha256: 'sha-2',
            mimeType: 'image/png',
            sizeBytes: 64,
          },
        ],
      }),
      isCode: true,
    },
  };

  render([done], false);
  await flushPromises();
  expect(container.querySelector('[data-vision-status="success"]')).not.toBeNull();
  expect(container.querySelector('[role="status"][aria-busy="true"]')).toBeNull();
  expect(container.querySelector('.tool-status-dot')?.getAttribute('data-tool-status')).toBe('success');
  // 成功态头部只有工具名、状态点与完整路径，不再展示“已识别 N 张图片”。
  expect(panelHeader().textContent).toContain('/Users/alice/chats/owner/demo.png');
  expect(panelHeader().textContent).not.toContain('Analyzed');
  expect(container.querySelector('[role="status"]')).toBeNull();
  // 图片行在折叠面板外常驻展示：chat 资源走原图预览，返回 403 的宿主路径隐藏且不渲染占位。
  expect(mockResource).toHaveBeenCalledWith('@chat/demo.png', 'owner', expect.anything());
  expect(container.querySelector('[data-vision-image-index="0"]')?.textContent).not.toContain('data:image');
  expect(container.querySelector('[data-vision-image-index="1"]')).toBeNull();
  expect(container.textContent).toContain('/Users/alice/chats/owner/demo.png');
  // 路径行已移除：只保留头部第一条图片路径。
  expect(container.querySelectorAll('[data-vision-open-path]')).toHaveLength(1);
  // 识别结果不再展示：没有“查看”按钮，也没有结果文本与截断提示。
  expect(container.querySelector('[data-vision-result]')).toBeNull();
  expect(container.querySelector('pre')).toBeNull();
  expect(container.textContent).not.toContain('{"label":"cat"}');
  expect(container.textContent).not.toContain('Analysis output was truncated');
  expect(container.querySelector('[data-vision-tool-details]')).toBeNull();

  expandPanel();
  // 折叠面板保留工具原始参数与结果代码块。
  const rawDetails = container.querySelector('[data-vision-tool-details]')!;
  expect(rawDetails).not.toBeNull();
  expect(rawDetails.querySelector('.tool-call-result')).not.toBeNull();
  expect(rawDetails.textContent).toContain('prompt');
  expect(rawDetails.textContent).toContain('describe');
  expect(rawDetails.textContent).toContain('"content"');
  expect(rawDetails.textContent).toContain('"ok":true');
  expect(rawDetails.textContent).toContain('/private/outside.png');
  // 面板外只保留图片行；原始代码块在折叠面板内、位于图片行之前。
  const firstImageRow = container.querySelector('[data-vision-image-index="0"]')!;
  expect(rawDetails.compareDocumentPosition(firstImageRow) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it('previews host-path images via object URL with scan overlay and reuses cache on completion and lightbox open', async () => {
  mockGetAbsoluteResourceBlob.mockResolvedValue(new Blob(['img'], { type: 'image/png' }));
  const hostCall: TimelineNode = {
    id: 'h1',
    toolId: 'h1',
    kind: 'tool',
    toolName: 'vision_recognize',
    runId: 'run-1',
    ts: 1,
    argsText: JSON.stringify({
      images: [{ filePath: '/workspace/shot.png' }],
      prompt: 'inspect',
    }),
  };

  render([hostCall], true);
  await flushPromises();

  expect(mockGetAbsoluteResourceBlob).toHaveBeenCalledTimes(1);
  expect(mockGetAbsoluteResourceBlob).toHaveBeenCalledWith('/workspace/shot.png', { chatId: 'owner' });
  const img = container.querySelector<HTMLImageElement>('[data-vision-image-index="0"] img');
  expect(img).not.toBeNull();
  expect(img?.getAttribute('src')).toBe('blob:mock-1');
  expect(container.querySelector('[data-vision-image-index="0"] [data-vision-scan]')).not.toBeNull();

  const done: TimelineNode = {
    ...hostCall,
    status: 'success',
    result: {
      text: JSON.stringify({
        ok: true,
        content: 'done',
        images: [{ name: 'shot.png', filePath: '/workspace/shot.png', mimeType: 'image/png' }],
      }),
      isCode: true,
    },
  };
  render([done], false);
  await flushPromises();
  expect(mockGetAbsoluteResourceBlob).toHaveBeenCalledTimes(1);
  expect(container.querySelector('[data-vision-image-index="0"] img')?.getAttribute('src')).toBe('blob:mock-1');

  await act(async () => {
    container.querySelector<HTMLAnchorElement>('[data-vision-image-index="0"] a')!.click();
  });
  expect(mockGetAbsoluteResourceBlob).toHaveBeenCalledTimes(1);
  expect(document.body.querySelector('.ant-modal img')?.getAttribute('src')).toBe('blob:mock-1');
  expect(URL.revokeObjectURL).not.toHaveBeenCalled();
});

it('renders nothing while a host-path image preview is still loading', async () => {
  let resolveBlob!: (blob: Blob) => void;
  mockGetAbsoluteResourceBlob.mockImplementation(
    () => new Promise<Blob>((resolve) => { resolveBlob = resolve; }),
  );
  const hostCall: TimelineNode = {
    id: 'h-loading',
    toolId: 'h-loading',
    kind: 'tool',
    toolName: 'vision_recognize',
    runId: 'run-1',
    ts: 1,
    argsText: JSON.stringify({
      images: [{ filePath: '/workspace/pending.png' }],
      prompt: 'inspect',
    }),
  };

  render([hostCall], true);
  await flushPromises();

  expect(container.querySelector('[data-vision-image-index="0"]')).toBeNull();
  expect(container.querySelector('[data-vision-image-state]')).toBeNull();

  await act(async () => {
    resolveBlob(new Blob(['ok'], { type: 'image/png' }));
  });
  await flushPromises();
  expect(container.querySelector('[data-vision-image-index="0"] img')?.getAttribute('src')).toBe('blob:mock-1');
});

it.each([403, 404])('hides host-path tiles on %s and only warns when clicking the header path', async (status) => {
  mockGetAbsoluteResourceBlob.mockRejectedValue(new ApiError(`status-${status}`, { status }));
  const node: TimelineNode = {
    id: `v-${status}`,
    toolId: `v-${status}`,
    kind: 'tool',
    toolName: 'vision_recognize',
    runId: 'run-1',
    ts: 1,
    status: 'success',
    result: {
      text: JSON.stringify({
        ok: true,
        images: [{
          name: 'crop_lower.png',
          filePath: '/private/tmp/crop_lower.png',
        }],
      }),
      isCode: true,
    },
  };

  render([node], false, 'owner');
  await flushPromises();

  expect(container.querySelector('[data-vision-image-index="0"]')).toBeNull();
  expect(container.querySelector('[data-vision-image-state="missing"]')).toBeNull();

  const pathBtn = container.querySelector<HTMLElement>('[data-vision-open-path]')!;
  expect(pathBtn.textContent).toBe('/private/tmp/crop_lower.png');
  await act(async () => { pathBtn.click(); });
  expect(mockGetAbsoluteResourceBlob).toHaveBeenCalledWith('/private/tmp/crop_lower.png', { chatId: 'owner' });
  expect(mockWarning).toHaveBeenCalled();
  expect(container.querySelector('[data-vision-image-state="missing"]')).toBeNull();
  expect(container.querySelector('[data-vision-image-index="0"]')).toBeNull();
});

it('switches seamlessly from hidden running chat-dir hostPath (403) to @chat preview on result', async () => {
  mockGetAbsoluteResourceBlob.mockRejectedValue(new ApiError('forbidden', { status: 403 }));
  const runningHostChatDir: TimelineNode = {
    id: 'h-chat',
    toolId: 'h-chat',
    kind: 'tool',
    toolName: 'vision_recognize',
    runId: 'run-1',
    ts: 1,
    argsText: JSON.stringify({
      images: [{ filePath: '/host/zenmind-env/chats/owner/crop_left.png' }],
      prompt: 'inspect',
    }),
  };

  render([runningHostChatDir], true);
  await flushPromises();
  expect(container.querySelector('[data-vision-image-index="0"]')).toBeNull();

  const doneWithAlias: TimelineNode = {
    ...runningHostChatDir,
    status: 'success',
    result: {
      text: JSON.stringify({
        ok: true,
        content: 'text',
        images: [{ name: 'crop_left.png', filePath: '@chat/crop_left.png', url: '@chat/crop_left.png' }],
      }),
      isCode: true,
    },
  };
  render([doneWithAlias], false);
  await flushPromises();
  expect(container.querySelector('[data-vision-image-index="0"] [data-vision-image-state="ready"]')).not.toBeNull();
  expect(mockResource).toHaveBeenCalledWith('@chat/crop_left.png', 'owner', expect.anything());
});

it('retries a host-path preview once on success if it failed while running', async () => {
  mockGetAbsoluteResourceBlob
    .mockRejectedValueOnce(new ApiError('forbidden', { status: 403 }))
    .mockResolvedValueOnce(new Blob(['approved'], { type: 'image/png' }));

  const hostCall: TimelineNode = {
    id: 'h-retry',
    toolId: 'h-retry',
    kind: 'tool',
    toolName: 'vision_recognize',
    runId: 'run-1',
    ts: 1,
    argsText: JSON.stringify({
      images: [{ filePath: '/workspace/approved.png' }],
      prompt: 'inspect',
    }),
  };

  render([hostCall], true);
  await flushPromises();
  expect(mockGetAbsoluteResourceBlob).toHaveBeenCalledTimes(1);
  expect(container.querySelector('[data-vision-image-index="0"]')).toBeNull();

  const done: TimelineNode = {
    ...hostCall,
    status: 'success',
    result: {
      text: JSON.stringify({
        ok: true,
        content: 'done',
        images: [{ name: 'approved.png', filePath: '/workspace/approved.png' }],
      }),
      isCode: true,
    },
  };
  render([done], false);
  await flushPromises();
  expect(mockGetAbsoluteResourceBlob).toHaveBeenCalledTimes(2);
  expect(container.querySelector('[data-vision-image-index="0"] img')?.getAttribute('src')).toBe('blob:mock-1');
});

it('skips host-path preview requests in read-only mode', async () => {
  const node: TimelineNode = {
    id: 'h-ro',
    toolId: 'h-ro',
    kind: 'tool',
    toolName: 'vision_recognize',
    runId: 'run-1',
    ts: 1,
    status: 'success',
    result: {
      text: JSON.stringify({
        ok: true,
        images: [{ name: 'shot.png', filePath: '/workspace/shot.png' }],
      }),
      isCode: true,
    },
  };

  render([node], false, 'owner', { readOnly: true });
  await flushPromises();
  expect(mockGetAbsoluteResourceBlob).not.toHaveBeenCalled();
  expect(container.querySelector('[data-vision-image-index="0"]')).toBeNull();
});

it('renders error details inside the panel when vision recognition fails', () => {
  const failed: TimelineNode = {
    id: 'v2',
    toolId: 'v2',
    kind: 'tool',
    toolName: 'vision_recognize',
    runId: 'run-1',
    ts: 1,
    status: 'failed',
    result: {
      text: JSON.stringify({
        ok: false,
        message: 'vision model failed',
        images: [{
          name: 'broken.png',
          hostPath: '/private/tmp/broken.png',
          thumbnail: { dataUrl: 'data:image/jpeg;base64,DDDD', width: 128, height: 80 },
        }],
      }),
      isCode: true,
    },
  };
  render([failed], false);
  expect(container.querySelector('[data-vision-status="failed"]')).not.toBeNull();
  expect(container.querySelector('.tool-status-dot')?.getAttribute('data-tool-status')).toBe('failed');
  // 失败时头部不展示状态文案，也不展示路径。
  expect(panelHeader().textContent).toContain('Read image');
  expect(panelHeader().textContent).not.toContain('Failed to read image');
  expect(panelHeader().textContent).not.toContain('/private/tmp/broken.png');
  expect(container.querySelector('[data-vision-open-path]')).toBeNull();
  expect(container.querySelector('[role="status"]')).toBeNull();
  expect(container.textContent).not.toContain('vision model failed');
  expect(container.querySelector('[data-vision-error]')).toBeNull();

  expandPanel();
  expect(container.querySelector('[data-vision-error]')?.textContent).toBe('vision model failed');
});

it('hides images for failed calls that never loaded a source image', () => {
  const failed: TimelineNode = {
    ...runningCall,
    id: 'v3',
    toolId: 'v3',
    status: 'failed',
    result: {
      text: JSON.stringify({
        ok: false,
        error: 'vision_image_load_failed',
        message: 'stat /app-data/chats/c1/1.jpg: no such file or directory',
      }),
      isCode: true,
    },
  };
  render([failed], false);
  expect(container.querySelector('[data-vision-status="failed"]')).not.toBeNull();
  expect(container.querySelector('[data-vision-image-index]')).toBeNull();
  expect(mockResource).not.toHaveBeenCalled();
  expandPanel();
  expect(container.querySelector('[data-vision-error]')?.textContent).toContain('no such file or directory');
});

it('shows duration, wrap toggle and copy action at the top right of the header', async () => {
  const copyText = jest.fn().mockResolvedValue(undefined);
  const node: TimelineNode = {
    ...runningCall,
    status: 'success',
    durationMs: 14,
    result: {
      text: JSON.stringify({ ok: true, content: 'hello' }),
      isCode: true,
    },
  };

  render([node], false, 'owner', { copyText });
  // 折叠时头部不显示右上角功能按钮。
  expect(container.querySelector('[data-vision-actions]')).toBeNull();
  expandPanel();
  const actions = container.querySelector('[data-vision-actions]')!;
  expect(actions).not.toBeNull();
  // 功能按钮在折叠面板头部同一行（DOM 上是 .call 的绝对定位兄弟节点）。
  expect(actions.previousElementSibling).toBeNull();
  expect(actions.parentElement?.getAttribute('data-vision-status')).toBe('success');
  expect(container.querySelector('[data-vision-duration]')?.textContent).toBe('14ms');

  const copyButton = container.querySelector<HTMLButtonElement>('[data-vision-copy-details]')!;
  expect(copyButton.getAttribute('data-copy-state')).toBe('idle');
  await act(async () => { copyButton.click(); });
  expect(copyText).toHaveBeenCalledTimes(1);
  expect(copyText.mock.calls[0][0]).toContain('"prompt":"describe"');
  expect(copyText.mock.calls[0][0]).toContain('"content":"hello"');
  expect(copyText.mock.calls[0][0]).toContain('\n\n');
  expect(copyButton.getAttribute('data-copy-state')).toBe('copied');

  const wrapButton = container.querySelector<HTMLButtonElement>('[data-vision-wrap-toggle]')!;
  const rawCode = container.querySelector('[data-vision-tool-details] .tool-call-result') as HTMLElement;
  expect(rawCode.style.whiteSpace).toBe('nowrap');
  act(() => wrapButton.click());
  expect(rawCode.style.whiteSpace).toBe('pre-wrap');
  act(() => wrapButton.click());
  expect(rawCode.style.whiteSpace).toBe('nowrap');
});

it('opens workspace host-path images in the right side panel on both preview and header path click', async () => {
  mockGetAgentFile.mockResolvedValue({
    data: { path: 'Users/like/Documents/231224004004.jpg' },
  });
  mockGetAbsoluteResourceBlob.mockResolvedValue(new Blob(['img'], { type: 'image/jpeg' }));

  const node: TimelineNode = {
    id: 'ws-host',
    toolId: 'ws-host',
    kind: 'tool',
    toolName: 'vision_recognize',
    runId: 'run-1',
    ts: 1,
    status: 'success',
    result: {
      text: JSON.stringify({
        ok: true,
        content: 'desc',
        images: [{
          name: '231224004004.jpg',
          filePath: '/Users/like/Documents/231224004004.jpg',
          mimeType: 'image/jpeg',
        }],
      }),
      isCode: true,
    },
  };

  render([node], false, 'owner', {
    surfaceContext: { chatId: 'owner', agentKey: 'cutej' },
  });
  await flushPromises();

  expect(container.querySelector('[data-vision-image-index="0"] img')).not.toBeNull();

  await act(async () => {
    container.querySelector<HTMLAnchorElement>('[data-vision-image-index="0"] a')!.click();
  });
  await flushPromises();

  expect(mockGetAgentFile).toHaveBeenCalledWith({
    agentKey: 'cutej',
    path: '/Users/like/Documents/231224004004.jpg',
  });
  expect(mockOpen).toHaveBeenCalledWith({
    version: 1,
    kind: 'file',
    agentKey: 'cutej',
    path: 'Users/like/Documents/231224004004.jpg',
    title: '231224004004.jpg',
  });
  expect(document.body.querySelector('.ant-modal img')).toBeNull();

  mockOpen.mockClear();
  mockGetAgentFile.mockClear();

  await act(async () => {
    container.querySelector<HTMLButtonElement>('[data-vision-open-path]')!.click();
  });
  await flushPromises();

  expect(mockGetAgentFile).toHaveBeenCalledWith({
    agentKey: 'cutej',
    path: '/Users/like/Documents/231224004004.jpg',
  });
  expect(mockOpen).toHaveBeenCalledWith({
    version: 1,
    kind: 'file',
    agentKey: 'cutej',
    path: 'Users/like/Documents/231224004004.jpg',
    title: '231224004004.jpg',
  });
  expect(document.body.querySelector('.ant-modal img')).toBeNull();
});

it('falls back to modal lightbox when host-path is outside workspace (e.g. @temp)', async () => {
  mockGetAgentFile.mockRejectedValue(new ApiError('outside workspace', { status: 403 }));
  mockGetAbsoluteResourceBlob.mockResolvedValue(new Blob(['tmp'], { type: 'image/png' }));

  const node: TimelineNode = {
    id: 'tmp-host',
    toolId: 'tmp-host',
    kind: 'tool',
    toolName: 'vision_recognize',
    runId: 'run-1',
    ts: 1,
    status: 'success',
    result: {
      text: JSON.stringify({
        ok: true,
        content: 'desc',
        images: [{
          name: 'tmp.png',
          filePath: '/tmp/tmp.png',
          mimeType: 'image/png',
        }],
      }),
      isCode: true,
    },
  };

  render([node], false, 'owner', {
    surfaceContext: { chatId: 'owner', agentKey: 'cutej' },
  });
  await flushPromises();

  expect(mockGetAbsoluteResourceBlob).toHaveBeenCalledTimes(1);
  expect(container.querySelector('[data-vision-image-index="0"] img')?.getAttribute('src')).toBe('blob:mock-1');

  await act(async () => {
    container.querySelector<HTMLAnchorElement>('[data-vision-image-index="0"] a')!.click();
  });
  await flushPromises();

  expect(mockOpen).not.toHaveBeenCalled();
  expect(mockGetAbsoluteResourceBlob).toHaveBeenCalledTimes(1);
  expect(document.body.querySelector('.ant-modal img')?.getAttribute('src')).toBe('blob:mock-1');
});

it('warns without opening side panel or lightbox when both getAgentFile and getAbsoluteResourceBlob fail', async () => {
  mockGetAgentFile.mockRejectedValue(new ApiError('forbidden', { status: 403 }));
  mockGetAbsoluteResourceBlob.mockRejectedValue(new ApiError('forbidden', { status: 403 }));

  const node: TimelineNode = {
    id: 'both-fail',
    toolId: 'both-fail',
    kind: 'tool',
    toolName: 'vision_recognize',
    runId: 'run-1',
    ts: 1,
    status: 'success',
    result: {
      text: JSON.stringify({
        ok: true,
        images: [{
          name: 'denied.png',
          filePath: '/private/denied.png',
        }],
      }),
      isCode: true,
    },
  };

  render([node], false, 'owner', {
    surfaceContext: { chatId: 'owner', agentKey: 'cutej' },
  });
  await flushPromises();

  await act(async () => {
    container.querySelector<HTMLButtonElement>('[data-vision-open-path]')!.click();
  });
  await flushPromises();

  expect(mockOpen).not.toHaveBeenCalled();
  expect(mockWarning).toHaveBeenCalled();
  expect(document.body.querySelector('.ant-modal img')).toBeNull();
  expect(container.querySelector('[data-vision-image-state="missing"]')).toBeNull();
});

it('uses desktop HOST_FILE_LINK_GLOBAL bridge first for absolute hostPath clicks', async () => {
  const bridgeOpen = jest.fn().mockResolvedValue(true);
  (window as Window & { [HOST_FILE_LINK_GLOBAL]?: HostFileLinkBridge })[HOST_FILE_LINK_GLOBAL] = {
    open: bridgeOpen,
  };
  mockGetAbsoluteResourceBlob.mockResolvedValue(new Blob(['img'], { type: 'image/jpeg' }));

  const node: TimelineNode = {
    id: 'desktop-root',
    toolId: 'desktop-root',
    kind: 'tool',
    toolName: 'vision_recognize',
    runId: 'run-1',
    ts: 1,
    status: 'success',
    result: {
      text: JSON.stringify({
        ok: true,
        content: 'desc',
        images: [{
          name: '231224004004.jpg',
          filePath: '/Users/like/Documents/231224004004.jpg',
          mimeType: 'image/jpeg',
        }],
      }),
      isCode: true,
    },
  };

  render([node], false, 'owner', {
    surfaceContext: { chatId: 'owner', agentKey: 'cutej' },
  });
  await flushPromises();

  const thumbLink = container.querySelector<HTMLAnchorElement>('[data-vision-image-index="0"] a')!;
  expect(thumbLink.tagName).toBe('A');
  expect(thumbLink.getAttribute('href')).toBe('/Users/like/Documents/231224004004.jpg');
  const thumbClick = new MouseEvent('click', { bubbles: true, cancelable: true });
  await act(async () => {
    thumbLink.dispatchEvent(thumbClick);
  });
  await flushPromises();

  expect(thumbClick.defaultPrevented).toBe(true);
  expect(bridgeOpen).toHaveBeenCalledWith('/Users/like/Documents/231224004004.jpg', 'owner', 'cutej');
  expect(mockGetAgentFile).not.toHaveBeenCalled();
  expect(mockOpen).not.toHaveBeenCalled();
  expect(document.body.querySelector('.ant-modal img')).toBeNull();

  bridgeOpen.mockClear();

  const pathLink = container.querySelector<HTMLAnchorElement>('[data-vision-open-path]')!;
  expect(pathLink.tagName).toBe('A');
  expect(pathLink.getAttribute('href')).toBe('/Users/like/Documents/231224004004.jpg');
  const pathClick = new MouseEvent('click', { bubbles: true, cancelable: true });
  await act(async () => {
    pathLink.dispatchEvent(pathClick);
  });
  await flushPromises();

  expect(pathClick.defaultPrevented).toBe(true);
  expect(bridgeOpen).toHaveBeenCalledWith('/Users/like/Documents/231224004004.jpg', 'owner', 'cutej');
  expect(mockGetAgentFile).not.toHaveBeenCalled();
  expect(mockOpen).not.toHaveBeenCalled();
  expect(document.body.querySelector('.ant-modal img')).toBeNull();
});

it('falls through to workspace file intent when desktop HOST_FILE_LINK_GLOBAL bridge returns false', async () => {
  const bridgeOpen = jest.fn().mockResolvedValue(false);
  (window as Window & { [HOST_FILE_LINK_GLOBAL]?: HostFileLinkBridge })[HOST_FILE_LINK_GLOBAL] = {
    open: bridgeOpen,
  };
  mockGetAgentFile.mockResolvedValue({
    data: { path: 'docs/shot.png' },
  });
  mockGetAbsoluteResourceBlob.mockResolvedValue(new Blob(['img'], { type: 'image/png' }));

  const node: TimelineNode = {
    id: 'desktop-project',
    toolId: 'desktop-project',
    kind: 'tool',
    toolName: 'vision_recognize',
    runId: 'run-1',
    ts: 1,
    status: 'success',
    result: {
      text: JSON.stringify({
        ok: true,
        content: 'desc',
        images: [{
          name: 'shot.png',
          filePath: '/repo/docs/shot.png',
          mimeType: 'image/png',
        }],
      }),
      isCode: true,
    },
  };

  render([node], false, 'owner', {
    surfaceContext: { chatId: 'owner', agentKey: 'coder' },
  });
  await flushPromises();

  await act(async () => {
    container.querySelector<HTMLAnchorElement>('[data-vision-image-index="0"] a')!.click();
  });
  await flushPromises();

  expect(bridgeOpen).toHaveBeenCalledWith('/repo/docs/shot.png', 'owner', 'coder');
  expect(mockGetAgentFile).toHaveBeenCalledWith({
    agentKey: 'coder',
    path: '/repo/docs/shot.png',
  });
  expect(mockOpen).toHaveBeenCalledWith({
    version: 1,
    kind: 'file',
    agentKey: 'coder',
    path: 'docs/shot.png',
    title: 'shot.png',
  });
  expect(document.body.querySelector('.ant-modal img')).toBeNull();
});

