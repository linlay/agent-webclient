export const MAC_OPTION_IS_META_STORAGE_KEY = "agent-webclient.terminal.macOptionIsMeta";
const LEGACY_MAC_OPTION_IS_META_STORAGE_KEY = "zenmind.terminal.macOptionIsMeta";

type PreferenceStorage = Partial<Pick<Storage, "getItem" | "setItem">>;

export function isMacOptionPreferenceChange(key: string | null): boolean {
  return key === null || key === MAC_OPTION_IS_META_STORAGE_KEY || key === LEGACY_MAC_OPTION_IS_META_STORAGE_KEY;
}

export function isMacTerminalPlatform(platformLike?: string): boolean {
  const source =
    platformLike !== undefined
      ? platformLike
      : typeof navigator !== "undefined"
        ? navigator.platform || navigator.userAgent || ""
        : "";
  return /mac|darwin/i.test(source);
}

export function readMacOptionIsMeta(storage?: PreferenceStorage | null): boolean {
  try {
    const target = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
    const saved = target?.getItem?.(MAC_OPTION_IS_META_STORAGE_KEY);
    if (saved != null) return saved === "true";
    const legacy = target?.getItem?.(LEGACY_MAC_OPTION_IS_META_STORAGE_KEY);
    if (legacy !== "true" && legacy !== "false") return false;
    // Preserve the old key for rollback and honor it even when writes are blocked.
    writeMacOptionIsMeta(legacy === "true", target);
    return legacy === "true";
  } catch {
    return false;
  }
}

export function writeMacOptionIsMeta(
  enabled: boolean,
  storage?: PreferenceStorage | null,
): void {
  try {
    const target = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
    target?.setItem?.(MAC_OPTION_IS_META_STORAGE_KEY, enabled ? "true" : "false");
  } catch {
    // Ignore storage quota or security restrictions.
  }
}
