// Also embedded before the application bundle. Keep this module free of runtime imports.
export type RuntimeConfig = Record<string, unknown>;

export function readRuntimeConfigValue(key: string): unknown {
  const config = globalThis.__AGENT_WEBCLIENT_RUNTIME_CONFIG__;
  if (!config || typeof config !== "object") return undefined;
  return (config as RuntimeConfig)[key];
}

const defaultName = "AGENT";
const defaultSubtitle = "Webclient";

export function readProductBrand() {
  const value = readRuntimeConfigValue("PRODUCT_NAME");
  const name = typeof value === "string" ? value.trim() : "";
  return name
    ? { name, subtitle: "", title: name }
    : { name: defaultName, subtitle: defaultSubtitle, title: `${defaultName} ${defaultSubtitle}` };
}
