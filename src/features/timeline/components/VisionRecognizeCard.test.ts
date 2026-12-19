/** @jest-environment jsdom */
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { TimelineAttachmentView } from './TimelineAttachmentView';
import { VisionRecognizeCard } from './VisionRecognizeCard';
import { TimelineInteractionProvider } from './TimelineInteractionContext';
import type { TimelineNode } from '../lib/timelineState';

jest.mock('@/app/state/AppContext', () => ({ useAppState: () => ({ chatId: 'owner', chats: [] }) }));
const mockOpen = jest.fn();
const mockGetResourceBlob = jest.fn();
const mockGetAbsoluteResourceBlob = jest.fn();
const mockCanReveal = jest.fn(() => false);
const mockRevealPath = jest.fn();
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
jest.mock('@/shared/data/desktop/desktopLocalPathReveal', () => ({
  canRevealDesktopLocalPath: () => mockCanReveal(),
  requestDesktopLocalPathReveal: (targetPath: string) => mockRevealPath(targetPath),
}));
jest.mock('@/shared/data', () => ({
  ...jest.requireActual('@/shared/data'),
  getResourceBlob: (...args: unknown[]) => mockGetResourceBlob(...args),
  getAbsoluteResourceBlob: (...args: unknown[]) => mockGetAbsoluteResourceBlob(...args),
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

function resultToggle(): HTMLButtonElement {
  const button = container.querySelector<HTMLButtonElement>('[data-vision-result] button');
  if (!button) throw new Error('result toggle button is missing');
  return button;
}

function expandResult() {
  act(() => resultToggle().click());
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  mockOpen.mockClear();
  mockResource.mockClear();
  mockGetResourceBlob.mockReset();
  mockGetAbsoluteResourceBlob.mockReset();
  mockCanReveal.mockReturnValue(false);
  mockRevealPath.mockReset();
  mockWarning.mockClear();
  mockSuccess.mockClear();
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const runningCall: TimelineNode = {
  id: 'v1',
  toolId: 'v1',
  kind: 'tool',
  toolName: 'vision_recognize',
  runId: 'run-1',
  ts: 1,
  argsText: JSON.stringify({
    images: [{ referenceName: 'demo.png' }, { filePath: '/private/outside.png' }],
    prompt: 'describe',
  }),
};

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

it('shows streamed progress thumbnails while recognition is still running', () => {
  const runningWithProgress: TimelineNode = {
    ...runningCall,
    progressImages: [{
      name: 'demo.png',
      url: '@chat/demo.png',
      thumbnail: { dataUrl: 'data:image/jpeg;base64,EEEE', width: 128, height: 96 },
    }],
  };
  render([runningWithProgress], true);
  expect(container.querySelector('[data-vision-status="analyzing"]')).not.toBeNull();
  const tile = container.querySelector('[data-vision-image-index="0"] [data-vision-image-state="ready"]');
  expect(tile).not.toBeNull();
  expect(tile?.querySelector('img')?.getAttribute('src')).toBe('data:image/jpeg;base64,EEEE');
  expect(tile?.querySelector('[data-vision-scan]')).not.toBeNull();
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

it('flattens the recognition result inside the panel on success', () => {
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
            thumbnail: { dataUrl: 'data:image/jpeg;base64,AAAA', width: 128, height: 96 },
            mimeType: 'image/png',
            sizeBytes: 128,
          },
          {
            name: 'outside.png',
            filePath: '/private/outside.png',
            hostPath: '/private/outside.png',
            sha256: 'sha-2',
            thumbnail: { dataUrl: 'data:image/jpeg;base64,BBBB', width: 128, height: 64 },
            mimeType: 'image/png',
            sizeBytes: 64,
          },
        ],
      }),
      isCode: true,
    },
  };

  render([done], false);
  expect(container.querySelector('[data-vision-status="success"]')).not.toBeNull();
  expect(container.querySelector('[role="status"][aria-busy="true"]')).toBeNull();
  expect(container.querySelector('.tool-status-dot')?.getAttribute('data-tool-status')).toBe('success');
  // 成功态头部只有工具名、状态点与完整路径，不再展示“已识别 N 张图片”。
  expect(panelHeader().textContent).toContain('/Users/alice/chats/owner/demo.png');
  expect(panelHeader().textContent).not.toContain('Analyzed');
  expect(container.querySelector('[role="status"]')).toBeNull();
  // 图片行在折叠面板外常驻展示。
  const imgs = Array.from(container.querySelectorAll('img'));
  expect(imgs.map((img) => img.getAttribute('src'))).toEqual([
    'data:image/jpeg;base64,AAAA',
    'data:image/jpeg;base64,BBBB',
  ]);
  expect(container.textContent).toContain('/Users/alice/chats/owner/demo.png');
  // 路径行已移除：只保留头部第一条图片路径。
  expect(container.querySelectorAll('[data-vision-open-path]')).toHaveLength(1);
  // 结果行头部是一个“View”按钮，默认收起。
  expect(resultToggle().textContent).toBe('View');
  expect(resultToggle().getAttribute('aria-expanded')).toBe('false');
  expect(container.querySelector('pre')).toBeNull();
  expect(container.querySelector('[data-vision-tool-details]')).toBeNull();

  expandResult();
  expect(resultToggle().getAttribute('aria-expanded')).toBe('true');
  const pre = container.querySelector('pre')!;
  expect(pre.textContent).toBe('{"label":"cat"}');
  expect(container.textContent).toContain('Analysis output was truncated');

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
  // 面板外的顺序是图片行 → 识别结果；原始代码块在折叠面板内、位于两者之前。
  const firstImageRow = container.querySelector('[data-vision-image-index="0"]')!;
  expect(rawDetails.compareDocumentPosition(firstImageRow) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(firstImageRow.compareDocumentPosition(pre) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it('falls back to base64 lightbox when clicking the missing header path', async () => {
  mockGetAbsoluteResourceBlob.mockRejectedValue(new Error('404'));

  const node: TimelineNode = {
    id: 'v3',
    toolId: 'v3',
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
          hostPath: '/private/tmp/crop_lower.png',
          thumbnail: { dataUrl: 'data:image/jpeg;base64,CCCC', width: 128, height: 80 },
        }],
      }),
      isCode: true,
    },
  };

  render([node], false, 'owner');
  const pathBtn = container.querySelector<HTMLButtonElement>('[data-vision-open-path]')!;
  expect(pathBtn.textContent).toBe('/private/tmp/crop_lower.png');
  await act(async () => { pathBtn.click(); });
  expect(mockGetAbsoluteResourceBlob).toHaveBeenCalledWith('/private/tmp/crop_lower.png', { chatId: 'owner' });
  expect(mockWarning).toHaveBeenCalled();
  expect(document.body.textContent).toContain('Original image was moved or deleted; showing thumbnail preview');
  // 原图预览失败时，有缩略图的 tile 继续展示缩略图而不是异常占位。
  expect(container.querySelector('[data-vision-image-state="missing"]')).toBeNull();
  expect(
    container.querySelector<HTMLImageElement>('[data-vision-image-index="0"] img')?.getAttribute('src'),
  ).toBe('data:image/jpeg;base64,CCCC');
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
        message: 'stat /zenmind-env/chats/c1/1.jpg: no such file or directory',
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

it('hides unavailable images and keeps the missing placeholder after loading fails', async () => {
  mockGetAbsoluteResourceBlob.mockRejectedValue(new Error('404'));
  const node: TimelineNode = {
    id: 'v4',
    toolId: 'v4',
    kind: 'tool',
    toolName: 'vision_recognize',
    runId: 'run-1',
    ts: 1,
    status: 'success',
    result: {
      text: JSON.stringify({
        ok: true,
        images: [
          { name: 'ghost.png', hostPath: '/private/tmp/ghost.png' },
          {
            name: 'broken.png',
            hostPath: '/private/tmp/broken.png',
            thumbnail: { dataUrl: 'data:image/jpeg;base64,EEEE', width: 128, height: 80 },
          },
        ],
      }),
      isCode: true,
    },
  };

  render([node], false);
  // 没有缩略图和 url 的图片直接隐藏，有缩略图的图片正常展示。
  expect(container.querySelector('[data-vision-image-state="unavailable"]')).toBeNull();
  expect(container.querySelector('[data-vision-image-index="0"]')).toBeNull();
  expect(container.querySelector('[data-vision-image-index="1"]')).not.toBeNull();

  // 从头部路径点击尝试加载原图失败后出现文件不存在异常占位。
  await act(async () => {
    container.querySelector<HTMLButtonElement>('[data-vision-open-path]')!.click();
  });
  expect(mockGetAbsoluteResourceBlob).toHaveBeenCalledWith('/private/tmp/ghost.png', { chatId: 'owner' });
  expect(mockWarning).toHaveBeenCalled();
  expect(
    container.querySelector('[data-vision-image-index="0"] [data-vision-image-state="missing"]')?.textContent,
  ).toContain('File does not exist');

  // 缩略图本身加载失败也转为异常占位。
  const thumb = container.querySelector<HTMLImageElement>('[data-vision-image-index="1"] img')!;
  act(() => {
    thumb.dispatchEvent(new Event('error'));
  });
  expect(
    container.querySelector('[data-vision-image-index="1"] [data-vision-image-state="missing"]'),
  ).not.toBeNull();
});
