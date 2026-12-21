export const MAC_OPTION_IS_META_STORAGE_KEY = "agent-webclient.terminal.macOptionIsMeta";

type PreferenceStorage = Partial<Pick<Storage, "getItem" | "setItem">>;

export function isMacOptionPreferenceChange(key: string | null): boolean {
  return key === null || key === MAC_OPTION_IS_META_STORAGE_KEY;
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
    return target?.getItem?.(MAC_OPTION_IS_META_STORAGE_KEY) === "true";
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
