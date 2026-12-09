import { ApiError } from "@/shared/data/api/http";
import { getDictationAvailability, usesDictationHostAuth } from "@/shared/data/api/requests/dictation";

const retryDelays = [2_000, 5_000, 15_000];

export function watchDictationAvailability(publish: (available: boolean) => void) {
  const controller = new AbortController();
  const { signal } = controller;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let failures = 0;
  let pending = false;
  let available = false;

  async function probe() {
    if (signal.aborted || pending || document.hidden || !navigator.onLine) return;
    clearTimeout(timer);
    pending = true;
    try {
      const result = await getDictationAvailability(signal);
      if (signal.aborted) return;
      failures = 0;
      available = result;
      publish(result);
    } catch (error) {
      if (signal.aborted) return;
      const status = error instanceof ApiError ? error.status : null;
      // Desktop SSO can finish without a focus or network event in the guest.
      const waitingForLogin = usesDictationHostAuth() && (status === 401 || status === 403);
      if (waitingForLogin || status === null || status >= 500) {
        const delay = retryDelays[failures++] ?? (waitingForLogin ? 30_000 : undefined);
        if (delay !== undefined) timer = setTimeout(probe, delay);
      }
      if (status === 401 || status === 403) {
        available = false;
        publish(false);
      }
    } finally {
      pending = false;
    }
  }

  function resume() {
    if (pending || document.hidden || available) return;
    failures = 0;
    void probe();
  }

  void probe();
  window.addEventListener("online", probe);
  window.addEventListener("focus", resume);
  document.addEventListener("visibilitychange", resume);
  return () => {
    controller.abort();
    clearTimeout(timer);
    window.removeEventListener("online", probe);
    window.removeEventListener("focus", resume);
    document.removeEventListener("visibilitychange", resume);
  };
}
