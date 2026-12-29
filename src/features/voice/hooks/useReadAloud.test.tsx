/** @jest-environment jsdom */
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { useReadAloud } from "./useReadAloud";
import { READ_ALOUD_PATH } from "../lib/readAloud";

const player = { prepare: jest.fn(async () => undefined), start: jest.fn(), append: jest.fn(),
  close: jest.fn(), finish: jest.fn(), replay: jest.fn() };
let drain: () => void;
jest.mock("../lib/voiceAudioPlayer", () => ({
  VoiceAudioPlayer: jest.fn().mockImplementation(done => { drain = done; return player; }),
}));
jest.mock("@/shared/data", () => ({ createRequestId: () => "req", ensureAccessToken: async () => "fixture" }));
jest.mock("@/shared/utils/routing", () => ({ isDesktopAppMode: () => false }));

class Socket {
  static OPEN = 1;
  static all: Socket[] = [];
  readyState = 1;
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  send = jest.fn();
  close = jest.fn();
  constructor(readonly url: string, readonly protocols: string[]) { Socket.all.push(this); }
  message(data: unknown) { this.onmessage?.({ data }); }
  reply(type: string, sampleRate = 24000) { this.message(JSON.stringify({ type, requestId: "req", sampleRate, codec: "pcm_s16le" })); }
}

const error = jest.fn();
let reading: ReturnType<typeof useReadAloud>;
let root: Root;
function Harness({ chatId = "chat", sampleRate = 24000, cacheBytes = 8388608, timeoutMs = 15000 }:
  { chatId?: string; sampleRate?: number; cacheBytes?: number; timeoutMs?: number }) {
  reading = useReadAloud(chatId, { enabled: true, version: 1, websocketPath: READ_ALOUD_PATH,
    sampleRate, cacheBytes, timeoutMs }, error, "identity");
  return null;
}
beforeEach(() => {
  jest.clearAllMocks();
  Socket.all = [];
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, WebSocket: Socket, AudioContext: class {} });
  root = createRoot(document.createElement("div"));
  act(() => root.render(<Harness />));
});
afterEach(() => act(() => root.unmount()));

async function toggle(id = "run") {
  await act(async () => reading.toggle(id, "content"));
}

it("plays only by reference, drains the player after disconnect and replays locally within this chat", async () => {
  await toggle();
  const ws = Socket.all[0];
  expect(ws.url).toBe("ws://localhost/api/voice/read-aloud/ws");
  expect(ws.protocols).toEqual(["bearer.fixture"]);
  ws.onopen?.();
  expect(JSON.parse(ws.send.mock.calls[0][0])).toEqual({
    type: "read.start", requestId: "req", version: 1, chatId: "chat", runId: "run", contentId: "content",
  });
  expect(reading.active?.loading).toBe(true);
  const pcm = new ArrayBuffer(960);
  act(() => { ws.reply("read.ready"); ws.message(pcm); ws.reply("read.end"); });
  expect(player.append).toHaveBeenCalledWith(pcm);
  expect(ws.close).toHaveBeenCalled();
  expect(player.finish).toHaveBeenCalled();
  expect(reading.active?.loading).toBe(false);
  act(() => drain());
  expect(reading.active).toBeNull();
  await toggle();
  expect(player.replay).toHaveBeenCalledWith([pcm]);
  expect(Socket.all).toHaveLength(1);
  act(() => root.render(<Harness chatId="next" />));
  expect(reading.active).toBeNull();
  await toggle();
  expect(Socket.all).toHaveLength(2);
  expect(error).not.toHaveBeenCalled();
});

it("can stop before connecting, while waiting, or during sound, without caching a partial result", async () => {
  await act(async () => { reading.toggle("run", "content"); reading.toggle("run", "content"); });
  expect(Socket.all).toHaveLength(0);
  await toggle();
  await toggle();
  expect(Socket.all[0].close).toHaveBeenCalled();
  await toggle();
  const ws = Socket.all[1];
  act(() => { ws.reply("read.ready"); ws.message(new ArrayBuffer(2)); });
  await toggle("other");
  expect(JSON.parse(ws.send.mock.calls[0][0]).type).toBe("read.cancel");
  expect(ws.close).toHaveBeenCalled();
  expect(reading.active?.runId).toBe("other");
  act(() => { window.dispatchEvent(new CustomEvent("agent:dictation-active", { detail: true })); });
  expect(reading.active).toBeNull();
  expect(reading.enabled).toBe(false);
  act(() => { window.dispatchEvent(new CustomEvent("agent:dictation-active", { detail: false })); });
  await toggle();
  expect(player.replay).not.toHaveBeenCalled();
  expect(Socket.all).toHaveLength(4);
  act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); });
  expect(reading.active).toBeNull();
  expect(player.close).toHaveBeenCalledTimes(5);
  expect(error).not.toHaveBeenCalled();
});

it("releases the player on protocol error and does not automatically retry", async () => {
  await toggle();
  act(() => Socket.all[0].reply("read.error"));
  expect(reading.active).toBeNull();
  expect(error).toHaveBeenCalledTimes(1);
  expect(player.close).toHaveBeenCalled();
  expect(Socket.all).toHaveLength(1);
});

it("uses the configured playback rate, cache limit and inactivity timeout", async () => {
  jest.useFakeTimers();
  try {
    act(() => root.render(<Harness sampleRate={16000} cacheBytes={0} timeoutMs={2200} />));
    await toggle();
    const ws = Socket.all[0];
    act(() => { ws.reply("read.ready", 16000); ws.message(new ArrayBuffer(640)); ws.reply("read.end"); drain(); });
    expect(player.start).toHaveBeenCalledWith(16000);
    expect(error).not.toHaveBeenCalled();
    await toggle();
    expect(player.replay).not.toHaveBeenCalled();
    expect(Socket.all).toHaveLength(2);
    act(() => { jest.advanceTimersByTime(2199); });
    expect(error).not.toHaveBeenCalled();
    act(() => { jest.advanceTimersByTime(1); });
    expect(error).toHaveBeenCalledTimes(1);
    expect(reading.active).toBeNull();
  } finally {
    jest.useRealTimers();
  }
});
