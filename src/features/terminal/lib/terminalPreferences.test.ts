import {
  isMacOptionPreferenceChange,
  isMacTerminalPlatform,
  MAC_OPTION_IS_META_STORAGE_KEY,
  readMacOptionIsMeta,
  writeMacOptionIsMeta,
} from "./terminalPreferences";

describe("terminalPreferences", () => {
  it("detects macOS platforms safely", () => {
    expect(isMacTerminalPlatform("MacIntel")).toBe(true);
    expect(isMacTerminalPlatform("MacARM64")).toBe(true);
    expect(isMacTerminalPlatform("darwin")).toBe(true);
    expect(isMacTerminalPlatform("Win32")).toBe(false);
    expect(isMacTerminalPlatform("Linux x86_64")).toBe(false);
  });

  it("reads and persists macOptionIsMeta preference", () => {
    const store = new Map<string, string>();
    const storage: Pick<Storage, "getItem" | "setItem"> = {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => store.set(key, value),
    };

    expect(readMacOptionIsMeta(storage)).toBe(false);
    writeMacOptionIsMeta(true, storage);
    expect(store.get(MAC_OPTION_IS_META_STORAGE_KEY)).toBe("true");
    expect(readMacOptionIsMeta(storage)).toBe(true);

    writeMacOptionIsMeta(false, storage);
    expect(readMacOptionIsMeta(storage)).toBe(false);
  });

  it("reads only the current key and leaves missing or invalid preferences untouched", () => {
    const getItem = jest.fn().mockReturnValueOnce(null).mockReturnValueOnce("bad");
    const setItem = jest.fn();
    expect(readMacOptionIsMeta({ getItem, setItem })).toBe(false);
    expect(readMacOptionIsMeta({ getItem, setItem })).toBe(false);
    expect(getItem.mock.calls).toEqual([[MAC_OPTION_IS_META_STORAGE_KEY], [MAC_OPTION_IS_META_STORAGE_KEY]]);
    expect(setItem).not.toHaveBeenCalled();
  });

  it("refreshes only for the current key or a storage clear", () => {
    expect(isMacOptionPreferenceChange(MAC_OPTION_IS_META_STORAGE_KEY)).toBe(true);
    expect(isMacOptionPreferenceChange(null)).toBe(true);
    expect(isMacOptionPreferenceChange("other.terminal.macOptionIsMeta")).toBe(false);
  });

  it("falls back safely when storage throws", () => {
    const throwingStorage: Pick<Storage, "getItem" | "setItem"> = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("quota");
      },
    };

    expect(readMacOptionIsMeta(throwingStorage)).toBe(false);
    expect(() => writeMacOptionIsMeta(true, throwingStorage)).not.toThrow();
  });
});
