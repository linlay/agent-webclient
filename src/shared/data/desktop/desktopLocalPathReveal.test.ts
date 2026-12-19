/** @jest-environment jsdom */
import {
  DESKTOP_LOCAL_PATH_REVEAL_REQUEST_TYPE,
  DESKTOP_LOCAL_PATH_REVEAL_RESPONSE_TYPE,
  requestDesktopLocalPathReveal,
} from './desktopLocalPathReveal';

const globalWithRuntimeConfig = globalThis as typeof globalThis & {
  __AGENT_WEBCLIENT_RUNTIME_CONFIG__?: Record<string, unknown>;
};

describe('desktopLocalPathReveal', () => {
  afterEach(() => {
    delete globalWithRuntimeConfig.__AGENT_WEBCLIENT_RUNTIME_CONFIG__;
  });

  it('rejects relative paths locally without posting a bridge message', async () => {
    await expect(requestDesktopLocalPathReveal('relative/file.png')).resolves.toEqual({
      ok: false,
      code: 'invalid_path',
    });
  });

  it('sends reveal request over desktop host bridge and returns response', async () => {
    globalWithRuntimeConfig.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = { DESKTOP_APP: true };
    const parent = {
      postMessage: jest.fn((payload: { requestId: string; type: string; path: string }) => {
        expect(payload.type).toBe(DESKTOP_LOCAL_PATH_REVEAL_REQUEST_TYPE);
        expect(payload.path).toBe('/private/tmp/crop_lower.png');
        queueMicrotask(() => {
          window.dispatchEvent(
            new MessageEvent('message', {
              source: parent as unknown as Window,
              data: {
                type: DESKTOP_LOCAL_PATH_REVEAL_RESPONSE_TYPE,
                requestId: payload.requestId,
                ok: true,
              },
            }),
          );
        });
      }),
    };
    const originalParent = window.parent;
    Object.defineProperty(window, 'parent', { configurable: true, value: parent });
    try {
      await expect(requestDesktopLocalPathReveal('/private/tmp/crop_lower.png')).resolves.toEqual({
        ok: true,
      });
    } finally {
      Object.defineProperty(window, 'parent', { configurable: true, value: originalParent });
    }
  });
});
