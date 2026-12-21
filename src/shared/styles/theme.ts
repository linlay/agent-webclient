import { readBootAppearance, readThemeModeFromUrl as readUrl, type ThemeMode } from "./appearance/bootstrap";
export { THEME_STORAGE_KEY } from "./appearance/bootstrap";
export type { ThemeMode };

export function normalizeThemeMode(value: unknown): ThemeMode {
  return value === "dark" ? "dark" : "light";
}
export function readThemeModeFromUrl(search?: string): ThemeMode | null {
  return readUrl(search ?? (typeof window !== "undefined" ? window.location?.search : "") ?? "");
}
export function resolveInitialThemeMode(search?: string): ThemeMode {
  return readBootAppearance(search).resolvedTheme;
}
