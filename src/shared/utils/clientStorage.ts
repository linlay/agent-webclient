function memoryStorage(): Storage {
  const entries = new Map<string, string>();
  return {
    get length() { return entries.size; },
    clear: () => entries.clear(),
    getItem: key => entries.get(key) ?? null,
    key: index => [...entries.keys()][index] ?? null,
    removeItem: key => { entries.delete(key); },
    setItem: (key, value) => { entries.set(String(key), String(value)); },
  };
}
const localMemory = memoryStorage();
const sessionMemory = memoryStorage();
export function getClientStorage(kind: "local" | "session"): Storage {
  const fallback = kind === "local" ? localMemory : sessionMemory;
  try {
    const key = kind === "local" ? "localStorage" : "sessionStorage";
    const storage = (typeof window !== "undefined" ? window[key] : undefined) || globalThis[key];
    return storage && typeof storage.getItem === "function" ? storage : fallback;
  }
  catch { return fallback; }
}
