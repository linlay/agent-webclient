const RESERVED_SCHEMES = new Set(["http", "https", "javascript", "data", "vbscript", "file", "blob"]);

export function isConversationExportBrandId(value: unknown): value is string {
  return typeof value === "string" && /^[a-z][a-z0-9-]*$/u.test(value) && !RESERVED_SCHEMES.has(value);
}
