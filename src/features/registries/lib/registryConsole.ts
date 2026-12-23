import type {
  AdminRegistryCategory,
  AdminRegistryDetailResponse,
  AdminRegistryListDiagnostic,
  AdminRegistryListItem,
  AdminRegistryStatus,
  AdminRegistrySummary,
  AdminSourceResponse,
  AdminToolSummary,
  RegistryConsoleTab,
} from "@/shared/data";
import type { MaterialIconName } from "@/shared/ui/MaterialIcon";
import {
  resolveModelPresentation,
  type ModelPresentation,
} from "@/shared/icons/model";

export type RegistryStatusFilter = "all" | AdminRegistryStatus;
export type RegistryEditableCategory = AdminRegistryCategory;
export type RegistryTranslate = (
  key: string,
  params?: Record<string, unknown>,
) => string;

export const REGISTRY_CATEGORIES: RegistryEditableCategory[] = [
  "providers",
  "models",
];
// Only supported registry categories can be edited here.
export function isRegistryEditableCategory(category: string): category is RegistryEditableCategory {
  return REGISTRY_CATEGORIES.some(item => item === category);
}

export const REGISTRY_CONSOLE_TABS: RegistryConsoleTab[] = [
  ...REGISTRY_CATEGORIES,
  "tools",
];
export const REGISTRY_STATUS_FILTERS: RegistryStatusFilter[] = [
  "all",
  "ready",
  "invalid",
  "disabled",
];

export function translateWithFallback(
  t: RegistryTranslate,
  key: string,
  fallback: string,
): string {
  const translated = t(key);
  return translated === key ? fallback : translated;
}

export function registryItemKey(
  item: Pick<AdminRegistryListItem, "category" | "file">,
): string {
  return `${item.category}/${item.file}`;
}

export function defaultRegistryFileName(
  category: RegistryEditableCategory,
  existing: AdminRegistryListItem[],
): string {
  const stemByCategory: Record<RegistryEditableCategory, string> = {
    providers: "new-provider",
    models: "new-model",
  };
  const existingNames = new Set(
    existing
      .filter((item) => item.category === category)
      .map((item) => item.file),
  );
  const stem = stemByCategory[category];
  let index = 0;
  while (true) {
    const file = index === 0 ? `${stem}.yml` : `${stem}-${index + 1}.yml`;
    if (!existingNames.has(file)) return file;
    index += 1;
  }
}

/** 新建 registry 文件统一使用的扩展名；界面上作为固定后缀展示，用户不输入。 */
export const REGISTRY_FILE_EXTENSION = ".yml";

export type RegistryFileStemResult =
  | { ok: true; stem: string }
  | { ok: false; reason: "empty" | "invalid" };

/** 去掉 .yml / .yaml 扩展名，只留主干。 */
export function registryFileStem(file: string): string {
  return String(file ?? "").replace(/\.ya?ml$/i, "");
}

function yamlScalarText(raw: string): string {
  let value = raw.trim();
  if (value === "") return "";
  // 块标量、锚点、别名、流程集合都不是能直接当文件名用的标量。
  if (/^[|>&*[{]/.test(value)) return "";
  const quote = value[0];
  if (quote === '"' || quote === "'") {
    const end = value.indexOf(quote, 1);
    return end > 0 ? value.slice(1, end) : "";
  }
  // 行尾注释：只有 # 前面是空白或位于行首时才截断。
  const comment = value.search(/(^|\s)#/);
  if (comment >= 0) value = value.slice(0, comment);
  return value.trim();
}

/**
 * 从草稿 YAML 里取顶层 `key:` 标量，作为新建文件的默认文件名。
 * 这里只做轻量规则匹配（无 YAML 依赖）：跳过缩进行与空行，去引号与行尾注释；
 * 解析不到或不是标量时返回空串，由调用方回退。
 */
export function readDraftKey(content: string): string {
  if (typeof content !== "string") return "";
  for (const line of content.split(/\r?\n/)) {
    if (line.trim() === "") continue;
    // 只认顶层键：任何缩进行都跳过。
    if (/^\s/.test(line)) continue;
    const match = /^key\s*:\s*(.*)$/.exec(line);
    if (!match) continue;
    return yamlScalarText(match[1]);
  }
  return "";
}

/**
 * 规整用户输入的文件名主干：trim、剥掉粘贴进来的 .yml / .yaml 后缀，并按后端
 * `adminRegistryFilePath` 的约束拒绝非法名字（以 . 开头、含 .. 或路径分隔符等）。
 */
export function normalizeRegistryFileStem(
  input: string,
): RegistryFileStemResult {
  const stem = registryFileStem(String(input ?? "").trim()).trim();
  if (stem === "") return { ok: false, reason: "empty" };
  if (stem.startsWith(".")) return { ok: false, reason: "invalid" };
  if (stem.includes("..")) return { ok: false, reason: "invalid" };
  if (/[/\\:*?"<>|]/.test(stem)) return { ok: false, reason: "invalid" };
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(stem)) return { ok: false, reason: "invalid" };
  return { ok: true, stem };
}

/** 按主干、大小写不敏感地找同分类下已存在的文件；返回其真实文件名或空串。 */
export function findRegistryFileConflict(
  items: Pick<AdminRegistryListItem, "category" | "file">[],
  category: string,
  stem: string,
): string {
  const target = String(stem ?? "").trim().toLowerCase();
  if (!target) return "";
  const hit = items.find(
    (item) =>
      item.category === category &&
      registryFileStem(item.file).toLowerCase() === target,
  );
  return hit ? hit.file : "";
}

/**
 * 由主干拼出最终文件名。覆盖已有文件时沿用它自己的扩展名，
 * 避免同一个 key 落成 `foo.yml` 与 `foo.yaml` 两个文件。
 */
export function resolveRegistryFileName(
  stem: string,
  existingFile?: string,
): string {
  if (existingFile) {
    const extension = /\.ya?ml$/i.exec(existingFile);
    if (extension) return `${stem}${extension[0]}`;
  }
  return `${stem}${REGISTRY_FILE_EXTENSION}`;
}

/**
 * 新建草稿的默认文件名主干：优先取草稿里的 key，其次 detail.key，最后文件名主干；
 * 每一级都过一遍合法性校验，非法就继续回退，全部不可用时返回空串。
 */
export function defaultRegistryFileStem(
  content: string,
  fallbackKey?: string,
  fallbackFile?: string,
): string {
  const candidates = [
    readDraftKey(content),
    fallbackKey || "",
    registryFileStem(fallbackFile || ""),
  ];
  for (const candidate of candidates) {
    const normalized = normalizeRegistryFileStem(candidate);
    if (normalized.ok) return normalized.stem;
  }
  return "";
}

export function registryTemplateForCategory(
  category: RegistryEditableCategory,
  file: string,
): string {
  const key = file.replace(/\.ya?ml$/i, "");
  switch (category) {
    case "providers":
      return [
        `key: ${key}`,
        "name: ",
        "icon: default",
        "baseUrl: https://api.example.com",
        "apiKey: ",
        "defaultModel: ",
        "protocols:",
        "  OPENAI:",
        "    endpointPath: /v1/chat/completions",
        "",
      ].join("\n");
    case "models":
      return [
        `key: ${key}`,
        "name: New Model",
        "icon: default",
        "provider: ",
        "protocol: OPENAI",
        `modelId: ${key}`,
        "isVision: false",
        "isReasoner: false",
        "isFunction: true",
        "maxInputTokens: 128000",
        "maxOutputTokens: 8192",
        "",
      ].join("\n");
  }
}

export function summaryLine(
  summary: Record<string, unknown> | undefined,
): string {
  if (!summary) return "";
  return Object.entries(summary)
    .filter(
      ([, value]) =>
        value !== undefined && value !== null && String(value).trim() !== "",
    )
    .slice(0, 4)
    .map(([key, value]) =>
      `${key}: ${Array.isArray(value) ? value.join(", ") : String(value)}`,
    )
    .join(" · ");
}

export function registryStatusTone(
  status: AdminRegistryStatus,
): "accent" | "danger" | "muted" {
  if (status === "invalid") return "danger";
  if (status === "disabled") return "muted";
  return "accent";
}

export function registryDiagnosticText(
  item: AdminRegistryListDiagnostic | undefined,
): string {
  return item ? item.message || item.code : "";
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function summaryString(
  summary: Record<string, unknown> | undefined,
  key: string,
): string {
  return stringValue(summary?.[key]);
}

function summaryBool(
  summary: Record<string, unknown> | undefined,
  key: string,
): boolean {
  const value = summary?.[key];
  if (typeof value === "boolean") return value;
  return typeof value === "string"
    ? ["true", "yes", "1", "on", "enabled"].includes(
        value.trim().toLowerCase(),
      )
    : false;
}

function modelTypeLabel(rawType: unknown): string {
  const type = stringValue(rawType);
  return type === "image-generation" ? "image" : type;
}

export function readToolKind(tool: AdminToolSummary): string {
  return stringValue(tool.kind);
}

export function readToolSourceType(tool: AdminToolSummary): string {
  return stringValue(tool.sourceType);
}

export function readToolSourceCategory(tool: AdminToolSummary): string {
  return stringValue(tool.sourceCategory);
}

export function toolSourceLabel(
  sourceCategory: string,
  t: RegistryTranslate,
): string {
  switch (sourceCategory.toLowerCase()) {
    case "platform":
      return t("toolSource.platform");
    case "external":
      return t("toolSource.external");
    default:
      return sourceCategory || "--";
  }
}

export function toolListOwnerLabel(
  item: AdminRegistryListItem,
  t: RegistryTranslate,
): string {
  const sourceCategory = stringValue(item.summary?.sourceCategory);
  return sourceCategory ? toolSourceLabel(sourceCategory, t) : "";
}

export function listItemOwnerLabel(
  item: AdminRegistryListItem,
  isToolsTab: boolean,
  t: RegistryTranslate,
): string {
  return isToolsTab ? toolListOwnerLabel(item, t) : "";
}

export function toolSourceTone(
  sourceCategory: string,
): "accent" | "default" | "muted" {
  return sourceCategory.toLowerCase() === "external" ? "default" : "muted";
}

export function normalizeToolToSummary(
  tool: AdminToolSummary,
): AdminRegistryListItem {
  const kind = readToolKind(tool);
  const sourceType = readToolSourceType(tool);
  const sourceCategory = readToolSourceCategory(tool);
  return {
    category: "tools" as AdminRegistryCategory,
    file: tool.key || tool.name || "unknown",
    key: tool.key,
    name: tool.name || tool.label || tool.key,
    status: "ready",
    summary: {
      sourceCategory,
      sourceType,
      kind,
      description: tool.description,
    },
  };
}

export function toolSearchHaystack(tool: AdminToolSummary): string {
  return [
    tool.key,
    tool.name,
    tool.label,
    tool.description,
    tool.sourceType,
    tool.sourceCategory,
    readToolKind(tool),
  ]
    .filter((value) => typeof value === "string" && value.trim() !== "")
    .join(" ")
    .toLowerCase();
}

export function toolListMeta(item: AdminRegistryListItem): string {
  const key = stringValue(item.summary?.key) || item.key || item.file;
  return [
    key,
    stringValue(item.summary?.sourceType),
    stringValue(item.summary?.sourceCategory),
    stringValue(item.summary?.kind),
  ]
    .filter((value) => value.trim() !== "" && value !== "--")
    .join(" · ");
}

export function registryListTitle(item: AdminRegistryListItem): string {
  if (item.category === "providers") {
    return item.key || item.name || item.file;
  }
  return item.name || item.key || item.file;
}

export function registryItemIcon(
  item: AdminRegistryListItem,
): Pick<ModelPresentation, "family" | "icon" | "isMonochrome"> | null {
  if (!isRegistryEditableCategory(item.category)) return null;
  return resolveModelPresentation({
    key: "",
    icon: summaryString(item.summary, "icon"),
  });
}

export function registryListMeta(
  item: AdminRegistryListItem,
  _t: RegistryTranslate,
): string {
  const summary = item.summary;
  switch (item.category) {
    case "providers":
      return summaryString(summary, "baseUrl") || registryDiagnosticText(item.diagnostic) || "--";
    case "models":
      return (
        [
          summaryString(summary, "provider"),
          summaryString(summary, "protocol"),
          modelTypeLabel(summary?.type),
        ]
          .filter(Boolean)
          .join(" · ") || registryDiagnosticText(item.diagnostic) || "--"
      );
    default:
      return summaryLine(summary) || registryDiagnosticText(item.diagnostic) || "--";
  }
}

export interface RegistryCapabilityChip {
  key: "vision" | "reasoner" | "function";
  icon: MaterialIconName;
  labelKey: string;
}

export function registryCapabilityChips(
  item: AdminRegistryListItem,
): RegistryCapabilityChip[] {
  if (item.category !== "models") return [];
  const chips: RegistryCapabilityChip[] = [];
  if (summaryBool(item.summary, "isVision")) {
    chips.push({
      key: "vision",
      icon: "visibility",
      labelKey: "registryConsole.capability.vision",
    });
  }
  if (summaryBool(item.summary, "isReasoner")) {
    chips.push({
      key: "reasoner",
      icon: "psychology",
      labelKey: "registryConsole.capability.reasoner",
    });
  }
  if (summaryBool(item.summary, "isFunction")) {
    chips.push({
      key: "function",
      icon: "code",
      labelKey: "registryConsole.capability.function",
    });
  }
  return chips;
}

export function filterRegistryItems(
  items: AdminRegistryListItem[],
  filters: {
    searchText?: string;
    categoryFilter?: AdminRegistryCategory;
    statusFilter?: RegistryStatusFilter;
  },
): AdminRegistryListItem[] {
  const needle = (filters.searchText || "").trim().toLowerCase();
  const statusFilter = filters.statusFilter || "all";
  return items.filter((item) => {
    if (!isRegistryEditableCategory(item.category)) return false;
    if (filters.categoryFilter && item.category !== filters.categoryFilter) return false;
    if (statusFilter !== "all" && item.status !== statusFilter) return false;
    if (!needle) return true;
    return [
      item.category,
      item.file,
      item.key,
      item.name,
      registryListTitle(item),
      registryListMeta(item, (key) => key),
      summaryLine(item.summary),
      registryDiagnosticText(item.diagnostic),
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase()
      .includes(needle);
  });
}

export function registryDetailToListItem(
  detail: AdminRegistrySummary,
): AdminRegistryListItem {
  const first = detail.diagnostics?.[0];
  return {
    category: detail.category,
    file: detail.file,
    key: detail.key,
    name: detail.name,
    status: detail.status,
    summary: detail.summary,
    diagnostic: first
      ? { severity: first.severity, code: first.code, message: first.message }
      : undefined,
    diagnosticCount: detail.diagnostics?.length || undefined,
    updatedAt: detail.updatedAt,
  };
}

export function registryDetailFromSource(
  source: AdminSourceResponse,
  fallback: Partial<AdminRegistryDetailResponse> = {},
): AdminRegistryDetailResponse {
  return {
    category: source.target.category as AdminRegistryCategory,
    file: source.target.file || "",
    key: fallback.key,
    name: fallback.name,
    status: fallback.status || "ready",
    summary: fallback.summary || {},
    diagnostics: fallback.diagnostics,
    source: source.source,
    content: source.content,
    encoding: source.encoding,
    sha256: source.sha256,
    updatedAt: source.updatedAt,
    size: source.size,
  };
}
