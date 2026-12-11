import { ApiError } from "@/shared/data/api/http";
import { getDictationAvailability, usesDictationHostAuth } from "@/shared/data/api/requests/dictation";
import { watchDictationAvailability } from "./dictationAvailability";

jest.mock("@/shared/data/api/requests/dictation", () => ({
  getDictationAvailability: jest.fn(),
  usesDictationHostAuth: jest.fn(),
}));

const probe = jest.mocked(getDictationAvailability);
const publish = jest.fn();
let stop: () => void;
const globals = ["window", "document", "navigator"] as const;
const descriptors = globals.map(key => Object.getOwnPropertyDescriptor(globalThis, key));

beforeEach(() => {
  jest.useFakeTimers();
  jest.resetAllMocks();
  jest.mocked(usesDictationHostAuth).mockReturnValue(true);
  Object.defineProperties(globalThis, {
    window: { configurable: true, value: new EventTarget() },
    document: { configurable: true, value: new EventTarget() },
    navigator: { configurable: true, value: { onLine: true } },
  });
});

afterEach(() => {
  stop();
  jest.useRealTimers();
  globals.forEach((key, index) => {
    const descriptor = descriptors[index];
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  });
});

test("a slow gateway recovers on retry and stops polling after success", async () => {
  probe.mockRejectedValueOnce(new ApiError("gateway", { status: 502 })).mockResolvedValue(true);
  stop = watchDictationAvailability(publish);
  window.dispatchEvent(new Event("focus"));
  await jest.advanceTimersByTimeAsync(1999);
  expect(probe).toHaveBeenCalledTimes(1);
  await jest.advanceTimersByTimeAsync(1);
  expect(publish).toHaveBeenCalledWith(true);
  await jest.advanceTimersByTimeAsync(60000);
  expect(probe).toHaveBeenCalledTimes(2);
});

test("Desktop login restores availability even without focus or online events", async () => {
  probe.mockRejectedValue(new ApiError("login", { status: 403 }));
  stop = watchDictationAvailability(publish);
  await jest.advanceTimersByTimeAsync(22000);
  expect(probe).toHaveBeenCalledTimes(4);
  probe.mockResolvedValue(true);
  await jest.advanceTimersByTimeAsync(30000);
  expect(publish).toHaveBeenLastCalledWith(true);
});

test("network failure retries are bounded and focus rechecks availability", async () => {
  probe.mockRejectedValue(new TypeError("network"));
  stop = watchDictationAvailability(publish);
  await jest.advanceTimersByTimeAsync(90000);
  expect(probe).toHaveBeenCalledTimes(4);
  probe.mockResolvedValue(true);
  window.dispatchEvent(new Event("focus"));
  await jest.advanceTimersByTimeAsync(0);
  expect(publish).toHaveBeenCalledWith(true);
});

test("disabled capability waits for foreground and cleanup ignores late responses", async () => {
  probe.mockResolvedValueOnce(false).mockResolvedValue(true);
  stop = watchDictationAvailability(publish);
  await jest.advanceTimersByTimeAsync(60000);
  expect(probe).toHaveBeenCalledTimes(1);
  document.dispatchEvent(new Event("visibilitychange"));
  stop();
  expect(probe.mock.calls[1][0].aborted).toBe(true);
  window.dispatchEvent(new Event("online"));
  await jest.advanceTimersByTimeAsync(60000);
  expect(probe).toHaveBeenCalledTimes(2);
  expect(publish).not.toHaveBeenCalledWith(true);
});
