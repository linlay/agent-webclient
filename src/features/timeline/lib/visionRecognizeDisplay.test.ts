import { buildVisionRecognizeDisplay, collectVisionThumbnails, isVisionRecognizeTool } from './visionRecognizeDisplay';
import { buildRunRenderEntries } from './timelineDisplay';
import type { TimelineNode } from './timelineState';

const call = (
  id: string,
  args: unknown = { images: [{ referenceName: 'demo.png' }], prompt: 'inspect' },
  extra: Partial<TimelineNode> = {},
): TimelineNode => ({
  id,
  toolId: id,
  kind: 'tool',
  toolName: 'vision_recognize',
  runId: 'r1',
  ts: 1,
  argsText: typeof args === 'string' ? args : JSON.stringify(args),
  ...extra,
});

describe('vision recognize display', () => {
  it('identifies vision_recognize nodes strictly by toolName and never merges calls', () => {
    expect(isVisionRecognizeTool(call('a'))).toBe(true);
    expect(isVisionRecognizeTool(call('b', undefined, { toolName: 'image_generate', toolLabel: '图像识别' }))).toBe(false);

    const sameRun = [call('a'), call('b')];
    expect(buildRunRenderEntries(sameRun)).toEqual([
      { kind: 'node', key: 'node_a', node: sameRun[0] },
      { kind: 'node', key: 'node_b', node: sameRun[1] },
    ]);

    const crossRun = [call('a'), call('b', undefined, { runId: 'r2' })];
    expect(buildRunRenderEntries(crossRun)).toHaveLength(2);
  });

  it('derives analyzing, ocr, preparing, recovering, canceled, missing and failed states', () => {
    expect(buildVisionRecognizeDisplay(call('a', '{"images":['), { active: true })).toMatchObject({
      status: 'preparing',
      busy: true,
    });
    expect(buildVisionRecognizeDisplay(call('a'), { active: true })).toMatchObject({
      status: 'analyzing',
      mode: 'analyzing',
      busy: true,
    });
    expect(
      buildVisionRecognizeDisplay(call('a', { images: [{ referenceName: 'scan.png' }], prompt: 'ocr', profile: 'ocr' }), {
        active: true,
      }),
    ).toMatchObject({
      status: 'ocr',
      mode: 'ocr',
      busy: true,
    });
    expect(buildVisionRecognizeDisplay(call('a'), { active: true, recovering: true })).toMatchObject({
      status: 'recovering',
      busy: false,
    });
    expect(buildVisionRecognizeDisplay(call('a'), { active: true, terminal: 'run.cancel' })).toMatchObject({
      status: 'canceled',
      busy: false,
    });
    expect(buildVisionRecognizeDisplay(call('a'), { active: true, terminal: 'run.complete' })).toMatchObject({
      status: 'missing',
      busy: false,
    });
    expect(buildVisionRecognizeDisplay(call('a'), { active: false }).busy).toBe(false);
    expect(
      buildVisionRecognizeDisplay(
        call('a', undefined, { result: { text: '{"ok":false,"message":"model failed"}', isCode: true } }),
        { active: true },
      ),
    ).toMatchObject({
      status: 'failed',
      errorText: 'model failed',
      busy: false,
    });
  });

  it('extracts safe @chat urls from args before completion and strips external host paths', () => {
    const running = buildVisionRecognizeDisplay(
      call('a', {
        images: [
          { referenceName: 'shot.png' },
          { filePath: '@chat/sub/chart.png' },
          { filePath: '/Users/alice/secret/private.png' },
        ],
        prompt: 'compare',
      }),
      { active: true },
    );
    expect(running.images).toEqual([
      { index: 0, name: 'shot.png', url: '@chat/shot.png', hostPath: undefined },
      { index: 1, name: 'chart.png', url: '@chat/sub/chart.png', hostPath: undefined },
      { index: 2, name: 'private.png', url: undefined, hostPath: '/Users/alice/secret/private.png' },
    ]);
  });

  it('prefers verified result metadata and never substitutes filePath for url', () => {
    const done = buildVisionRecognizeDisplay(
      call('a', undefined, {
        result: {
          text: JSON.stringify({
            ok: true,
            profile: 'ocr',
            outputFormat: 'json',
            content: '{"text":"hello"}',
            contentTruncated: true,
            images: [
              { name: 'shot.png', filePath: '/host/chat/shot.png', url: '@chat/shot.png', mimeType: 'image/png', sizeBytes: 120 },
              { name: 'ext.png', filePath: '/Users/alice/ext.png', mimeType: 'image/png', sizeBytes: 99 },
            ],
          }),
          isCode: true,
        },
      }),
      { active: false },
    );
    expect(done).toMatchObject({
      status: 'success',
      mode: 'ocr',
      outputFormat: 'json',
      content: '{"text":"hello"}',
      truncated: true,
      busy: false,
      images: [
        { index: 0, name: 'shot.png', url: '@chat/shot.png', mimeType: 'image/png', sizeBytes: 120 },
        { index: 1, name: 'ext.png', url: undefined, mimeType: 'image/png', sizeBytes: 99 },
      ],
    });
  });

  it('recovers safe @chat url from args or item.filePath when legacy results omit url', () => {
    const legacyChat = buildVisionRecognizeDisplay(
      call(
        'h1',
        { images: [{ filePath: '@chat/1.jpg' }], prompt: 'ocr' },
        {
          status: 'success',
          result: {
            text: JSON.stringify({
              ok: true,
              images: [{ name: '1.jpg', filePath: '/Users/alice/chats/c1/1.jpg', mimeType: 'image/jpeg', sizeBytes: 130700 }],
            }),
            isCode: true,
          },
        },
      ),
      { active: false },
    );
    expect(legacyChat).toMatchObject({
      status: 'success',
      images: [{ index: 0, name: '1.jpg', url: '@chat/1.jpg', mimeType: 'image/jpeg', sizeBytes: 130700 }],
    });

    const legacyRef = buildVisionRecognizeDisplay(
      call(
        'h2',
        { images: [{ referenceName: '1.jpg' }], prompt: 'ocr' },
        {
          status: 'success',
          result: {
            text: JSON.stringify({
              ok: true,
              images: [{ name: '1.jpg', filePath: '/Users/alice/chats/c1/1.jpg' }],
            }),
            isCode: true,
          },
        },
      ),
      { active: false },
    );
    expect(legacyRef.images[0]?.url).toBe('@chat/1.jpg');

    const resultAlias = buildVisionRecognizeDisplay(
      call('h3', { images: [{ filePath: '/host/fallback.png' }], prompt: 'inspect' }, {
        status: 'success',
        result: {
          text: JSON.stringify({
            ok: true,
            images: [{ name: 'shot.png', filePath: '@chat/shot.png' }],
          }),
          isCode: true,
        },
      }),
      { active: false },
    );
    expect(resultAlias.images[0]?.url).toBe('@chat/shot.png');

    const legacyExternal = buildVisionRecognizeDisplay(
      call(
        'h4',
        { images: [{ filePath: '/tmp/crop_lower.png' }], prompt: 'inspect' },
        {
          status: 'success',
          result: {
            text: JSON.stringify({
              ok: true,
              images: [{ name: 'crop_lower.png', filePath: '/private/tmp/crop_lower.png' }],
            }),
            isCode: true,
          },
        },
      ),
      { active: false },
    );
    expect(legacyExternal.images).toEqual([{ index: 0, name: 'crop_lower.png', url: undefined, hostPath: '/private/tmp/crop_lower.png' }]);
  });

  it('prefers streamed progress images with thumbnails while analyzing', () => {
    const running = buildVisionRecognizeDisplay(
      call(
        'p1',
        { images: [{ referenceName: 'demo.png' }], prompt: 'inspect' },
        {
          progressImages: [{
            name: 'demo.png',
            url: '@chat/demo.png',
            sha256: 'abc',
            thumbnail: { dataUrl: 'data:image/jpeg;base64,AAAA', width: 128, height: 96 },
          }],
        },
      ),
      { active: true },
    );
    expect(running.status).toBe('analyzing');
    expect(running.images[0]).toMatchObject({
      name: 'demo.png',
      url: '@chat/demo.png',
      thumbnailDataUrl: 'data:image/jpeg;base64,AAAA',
      thumbnailWidth: 128,
      thumbnailHeight: 96,
    });
  });

  it('does not fall back to args images for terminal results without result images', () => {
    const failed = buildVisionRecognizeDisplay(
      call(
        'f1',
        { images: [{ referenceName: '1.jpg' }], prompt: 'inspect' },
        {
          status: 'failed',
          result: {
            text: JSON.stringify({
              ok: false,
              error: 'vision_image_load_failed',
              message: 'stat /zenmind-env/chats/c1/1.jpg: no such file or directory',
            }),
            isCode: true,
          },
        },
      ),
      { active: false },
    );
    expect(failed.status).toBe('failed');
    expect(failed.images).toEqual([]);

    const doneWithoutImages = buildVisionRecognizeDisplay(
      call(
        'f2',
        { images: [{ referenceName: '1.jpg' }], prompt: 'inspect' },
        {
          status: 'success',
          result: { text: JSON.stringify({ ok: true, content: 'done' }), isCode: true },
        },
      ),
      { active: false },
    );
    expect(doneWithoutImages.status).toBe('success');
    expect(doneWithoutImages.images).toEqual([]);
  });

  it('parses base64 thumbnail and reuses it across deduplicated nodes via sha256', () => {
    const thumbDataUrl = 'data:image/jpeg;base64,AAAA';
    const first = call(
      't1',
      { images: [{ filePath: '@chat/1.jpg' }], prompt: 'pass 1' },
      {
        status: 'success',
        result: {
          text: JSON.stringify({
            ok: true,
            images: [{
              name: '1.jpg',
              url: '@chat/1.jpg',
              hostPath: '/Users/alice/chats/c1/1.jpg',
              sha256: 'DEADbeef',
              thumbnail: { dataUrl: thumbDataUrl, width: 128, height: 96 },
            }],
          }),
          isCode: true,
        },
      },
    );
    const second = call(
      't2',
      { images: [{ filePath: '@chat/1.jpg' }], prompt: 'pass 2' },
      {
        status: 'success',
        result: {
          text: JSON.stringify({
            ok: true,
            images: [{
              name: '1.jpg',
              url: '@chat/1.jpg',
              hostPath: '/Users/alice/chats/c1/1.jpg',
              sha256: 'deadbeef',
            }],
          }),
          isCode: true,
        },
      },
    );
    const lookup = collectVisionThumbnails([first, second]);
    expect(buildVisionRecognizeDisplay(second, { active: false }, lookup).images[0]).toMatchObject({
      name: '1.jpg',
      url: '@chat/1.jpg',
      hostPath: '/Users/alice/chats/c1/1.jpg',
      sha256: 'deadbeef',
      thumbnailDataUrl: thumbDataUrl,
      thumbnailWidth: 128,
      thumbnailHeight: 96,
    });
  });
});
