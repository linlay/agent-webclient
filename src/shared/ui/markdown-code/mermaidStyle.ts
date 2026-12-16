import type { LayoutLoaderDefinition } from "mermaid";

export type MermaidThemeMode = "light" | "dark";

export type MermaidPalette = {
  mode: MermaidThemeMode;
  key: string;
  fontFamily: string;
  canvasBg: string;
  nodeFill: string;
  nodeBorder: string;
  nodeText: string;
  mutedText: string;
  lineColor: string;
  clusterFill: string;
  clusterBorder: string;
  secondaryFill: string;
  tertiaryFill: string;
  edgeLabelFill: string;
  edgeLabelBorder: string;
  noteFill: string;
  noteBorder: string;
  accent: string;
  scale: readonly string[];
};

type RgbColor = [number, number, number];
type RgbaColor = [number, number, number, number];

declare const __AI_CHAT_HOST_DIAGRAMS__: boolean | undefined;

const SVG_NS = "http://www.w3.org/2000/svg";
const DEFAULT_FONT_FAMILY =
  '-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", "Segoe UI", Roboto, sans-serif';

const FALLBACK_SEEDS: Record<
  MermaidThemeMode,
  { bg: string; ink: string; accent: string }
> = {
  light: { bg: "#ffffff", ink: "#1d2129", accent: "#2663eb" },
  dark: { bg: "#181818", ink: "#f2f3f5", accent: "#4f88ff" },
};

const ROUNDED_RECT_RULES: ReadonlyArray<{
  selector: string;
  radius: number;
  minW: number;
  minH: number;
}> = [
  {
    selector:
      ".node rect.basic, .node rect.label-container, .statediagram-state rect.basic, .stateGroup rect, .classGroup rect, .requirement rect, .architecture-service rect",
    radius: 12,
    minW: 28,
    minH: 20,
  },
  {
    selector: "rect.actor, rect.er.entityBox, rect.labelBox",
    radius: 10,
    minW: 24,
    minH: 18,
  },
  {
    selector: ".cluster rect, .statediagram-cluster rect",
    radius: 14,
    minW: 36,
    minH: 24,
  },
  {
    selector: "rect.note",
    radius: 8,
    minW: 20,
    minH: 16,
  },
  {
    selector: 'rect.task, rect[class^="activation"]',
    radius: 4,
    minW: 8,
    minH: 8,
  },
];

const SKIP_ROUNDING_SELECTOR =
  "rect.er.attributeBoxOdd, rect.er.attributeBoxEven, rect.divider, rect.background, rect.grid";

const END_ARROW_MARKER_PATTERN =
  /(?:-pointEnd(?:-margin)?|-barbEnd(?:-margin)?|-dependencyEnd|-arrowhead)$/u;
const START_ARROW_MARKER_PATTERN =
  /(?:-pointStart(?:-margin)?|-barbStart(?:-margin)?|-dependencyStart)$/u;

const elkRegistrationCache = new WeakMap<object, Promise<boolean>>();

function clampChannel(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}

function clampUnit(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function parseColorChannel(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.endsWith("%")) {
    const pct = Number(trimmed.slice(0, -1));
    return Number.isFinite(pct) ? clampChannel((pct / 100) * 255) : null;
  }
  const num = Number(trimmed);
  return Number.isFinite(num) ? clampChannel(num) : null;
}

function parseAlphaChannel(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.endsWith("%")) {
    const pct = Number(trimmed.slice(0, -1));
    return Number.isFinite(pct) ? clampUnit(pct / 100) : null;
  }
  const num = Number(trimmed);
  return Number.isFinite(num) ? clampUnit(num) : null;
}

export function parseCssColor(value: string): RgbaColor | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.toLowerCase() === "transparent") return [0, 0, 0, 0];

  if (trimmed.startsWith("#")) {
    let hex = trimmed.slice(1);
    if (!/^[0-9a-fA-F]+$/u.test(hex)) return null;
    if (hex.length === 3 || hex.length === 4) {
      hex = [...hex].map((ch) => ch + ch).join("");
    }
    if (hex.length !== 6 && hex.length !== 8) return null;
    const r = Number.parseInt(hex.slice(0, 2), 16);
    const g = Number.parseInt(hex.slice(2, 4), 16);
    const b = Number.parseInt(hex.slice(4, 6), 16);
    const a = hex.length === 8 ? Number.parseInt(hex.slice(6, 8), 16) / 255 : 1;
    return [r, g, b, clampUnit(a)];
  }

  const match = /^rgba?\(([^)]+)\)$/iu.exec(trimmed);
  if (!match) return null;
  const body = match[1].trim();
  if (!body) return null;

  if (body.includes(",")) {
    const parts = body.split(",");
    if (parts.length !== 3 && parts.length !== 4) return null;
    const r = parseColorChannel(parts[0]);
    const g = parseColorChannel(parts[1]);
    const b = parseColorChannel(parts[2]);
    const a = parts.length === 4 ? parseAlphaChannel(parts[3]) : 1;
    if (r === null || g === null || b === null || a === null) return null;
    return [r, g, b, a];
  }

  const slashParts = body.split("/");
  if (slashParts.length > 2) return null;
  const rgbTokens = slashParts[0].trim().split(/\s+/u).filter(Boolean);
  if (rgbTokens.length !== 3) return null;
  const r = parseColorChannel(rgbTokens[0]);
  const g = parseColorChannel(rgbTokens[1]);
  const b = parseColorChannel(rgbTokens[2]);
  const a = slashParts.length === 2 ? parseAlphaChannel(slashParts[1]) : 1;
  if (r === null || g === null || b === null || a === null) return null;
  return [r, g, b, a];
}

export function compositeOver(fg: RgbaColor, bg: RgbColor): RgbColor {
  const alpha = clampUnit(fg[3]);
  return [
    clampChannel(fg[0] * alpha + bg[0] * (1 - alpha)),
    clampChannel(fg[1] * alpha + bg[1] * (1 - alpha)),
    clampChannel(fg[2] * alpha + bg[2] * (1 - alpha)),
  ];
}

export function mixRgb(a: RgbColor, b: RgbColor, ratio: number): RgbColor {
  const t = clampUnit(ratio);
  return [
    clampChannel(a[0] + (b[0] - a[0]) * t),
    clampChannel(a[1] + (b[1] - a[1]) * t),
    clampChannel(a[2] + (b[2] - a[2]) * t),
  ];
}

export function rgbToHex(rgb: RgbColor): string {
  return `#${rgb
    .map((channel) => clampChannel(channel).toString(16).padStart(2, "0"))
    .join("")}`;
}

function rgbToHsl([r, g, b]: RgbColor): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  switch (max) {
    case rn:
      h = (gn - bn) / d + (gn < bn ? 6 : 0);
      break;
    case gn:
      h = (bn - rn) / d + 2;
      break;
    default:
      h = (rn - gn) / d + 4;
      break;
  }
  return [h * 60, s, l];
}

function hslToRgb(h: number, s: number, l: number): RgbColor {
  const hue = ((h % 360) + 360) % 360;
  const sat = clampUnit(s);
  const light = clampUnit(l);
  if (sat === 0) {
    const gray = clampChannel(light * 255);
    return [gray, gray, gray];
  }
  const c = (1 - Math.abs(2 * light - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = light - c / 2;
  let rn = 0;
  let gn = 0;
  let bn = 0;
  if (hue < 60) {
    rn = c;
    gn = x;
  } else if (hue < 120) {
    rn = x;
    gn = c;
  } else if (hue < 180) {
    gn = c;
    bn = x;
  } else if (hue < 240) {
    gn = x;
    bn = c;
  } else if (hue < 300) {
    rn = x;
    bn = c;
  } else {
    rn = c;
    bn = x;
  }
  return [
    clampChannel((rn + m) * 255),
    clampChannel((gn + m) * 255),
    clampChannel((bn + m) * 255),
  ];
}

export function buildHarmoniousScale(
  accentRgb: RgbColor,
  bgRgb: RgbColor,
  darkMode: boolean,
): readonly string[] {
  const [baseHue, baseSat] = rgbToHsl(accentRgb);
  const anchorHue = baseSat < 0.05 ? 218 : baseHue;
  const hueOffsets = [0, 34, -34, 68, -68, 128, -128, 178];
  const satLevels = darkMode
    ? [0.34, 0.3, 0.36, 0.28, 0.32, 0.35, 0.29, 0.33]
    : [0.36, 0.32, 0.38, 0.28, 0.34, 0.37, 0.3, 0.35];
  const lightLevels = darkMode
    ? [0.27, 0.25, 0.3, 0.24, 0.28, 0.26, 0.31, 0.29]
    : [0.89, 0.91, 0.87, 0.92, 0.88, 0.9, 0.86, 0.91];

  return hueOffsets.map((offset, index) => {
    const rawRgb = hslToRgb(
      anchorHue + offset,
      satLevels[index],
      lightLevels[index],
    );
    return rgbToHex(mixRgb(rawRgb, bgRgb, darkMode ? 0.14 : 0.1));
  });
}

function resolveOpaqueSeed(
  rawValue: string | undefined,
  fallbackHex: string,
  backingRgb: RgbColor,
): RgbColor {
  const parsed = rawValue ? parseCssColor(rawValue) : null;
  if (parsed) return compositeOver(parsed, backingRgb);
  const fallback = parseCssColor(fallbackHex);
  return fallback ? compositeOver(fallback, backingRgb) : backingRgb;
}

export function readDocumentMermaidPalette(
  forcedMode?: MermaidThemeMode,
): MermaidPalette {
  const hasDocument = typeof document !== "undefined";
  const pageMode: MermaidThemeMode =
    hasDocument && document.documentElement.dataset.theme === "dark"
      ? "dark"
      : "light";
  const mode = forcedMode ?? pageMode;
  const seeds = FALLBACK_SEEDS[mode];

  const canReadDocumentVars =
    hasDocument &&
    typeof getComputedStyle === "function" &&
    (!forcedMode || forcedMode === pageMode);

  const styles = canReadDocumentVars
    ? getComputedStyle(document.documentElement)
    : null;
  const readVar = (name: string) => styles?.getPropertyValue(name).trim() || "";

  const fallbackBg: RgbColor =
    mode === "dark" ? [24, 24, 24] : [255, 255, 255];
  const bg = resolveOpaqueSeed(readVar("--bg-base"), seeds.bg, fallbackBg);
  const ink = resolveOpaqueSeed(readVar("--ink"), seeds.ink, bg);
  const accent = resolveOpaqueSeed(readVar("--accent"), seeds.accent, bg);
  const fontFamily = readVar("--font-sans") || DEFAULT_FONT_FAMILY;

  const isDark = mode === "dark";
  const nodeFillRgb = isDark
    ? mixRgb(mixRgb(bg, ink, 0.085), accent, 0.075)
    : mixRgb(mixRgb(bg, ink, 0.04), accent, 0.055);
  const nodeBorderRgb = isDark
    ? mixRgb(mixRgb(bg, ink, 0.21), accent, 0.14)
    : mixRgb(mixRgb(bg, ink, 0.14), accent, 0.11);
  const mutedTextRgb = mixRgb(bg, ink, isDark ? 0.68 : 0.58);
  const lineColorRgb = isDark
    ? mixRgb(mixRgb(bg, ink, 0.48), accent, 0.16)
    : mixRgb(mixRgb(bg, ink, 0.4), accent, 0.14);
  const clusterFillRgb = isDark
    ? mixRgb(mixRgb(bg, ink, 0.04), accent, 0.035)
    : mixRgb(mixRgb(bg, ink, 0.018), accent, 0.025);
  const clusterBorderRgb = mixRgb(nodeBorderRgb, bg, isDark ? 0.22 : 0.18);
  const secondaryFillRgb = isDark
    ? mixRgb(mixRgb(bg, ink, 0.06), accent, 0.05)
    : mixRgb(mixRgb(bg, ink, 0.025), accent, 0.035);
  const tertiaryFillRgb = isDark
    ? mixRgb(mixRgb(bg, ink, 0.11), accent, 0.1)
    : mixRgb(mixRgb(bg, ink, 0.055), accent, 0.08);
  const edgeLabelFillRgb = isDark ? mixRgb(bg, ink, 0.045) : bg;
  const noteFillRgb = isDark
    ? mixRgb(mixRgb(bg, ink, 0.07), accent, 0.09)
    : mixRgb(mixRgb(bg, ink, 0.025), accent, 0.07);

  const canvasBg = rgbToHex(bg);
  const nodeFill = rgbToHex(nodeFillRgb);
  const nodeBorder = rgbToHex(nodeBorderRgb);
  const nodeText = rgbToHex(ink);
  const mutedText = rgbToHex(mutedTextRgb);
  const lineColor = rgbToHex(lineColorRgb);
  const clusterFill = rgbToHex(clusterFillRgb);
  const clusterBorder = rgbToHex(clusterBorderRgb);
  const secondaryFill = rgbToHex(secondaryFillRgb);
  const tertiaryFill = rgbToHex(tertiaryFillRgb);
  const edgeLabelFill = rgbToHex(edgeLabelFillRgb);
  const edgeLabelBorder = nodeBorder;
  const noteFill = rgbToHex(noteFillRgb);
  const noteBorder = nodeBorder;
  const accentHex = rgbToHex(accent);
  const scale = buildHarmoniousScale(accent, bg, isDark);

  const key = [
    mode,
    nodeFill,
    nodeBorder,
    nodeText,
    lineColor,
    edgeLabelFill,
    accentHex,
  ].join("|");

  return {
    mode,
    key,
    fontFamily,
    canvasBg,
    nodeFill,
    nodeBorder,
    nodeText,
    mutedText,
    lineColor,
    clusterFill,
    clusterBorder,
    secondaryFill,
    tertiaryFill,
    edgeLabelFill,
    edgeLabelBorder,
    noteFill,
    noteBorder,
    accent: accentHex,
    scale,
  };
}

function buildIndexedScaleVariables(
  palette: MermaidPalette,
): Record<string, string> {
  const vars: Record<string, string> = {};
  palette.scale.forEach((color, index) => {
    vars[`cScale${index}`] = color;
    vars[`cScaleLabel${index}`] = palette.nodeText;
    vars[`pie${index + 1}`] = color;
    vars[`git${index}`] = color;
    vars[`gitBranchLabel${index}`] = palette.nodeText;
    vars[`fillType${index}`] = color;
  });
  return vars;
}

function buildMermaidThemeCss(palette: MermaidPalette): string {
  return [
    `.nodeLabel, .label, .edgeLabel, .actor, .messageText, .noteText, text { font-family: ${palette.fontFamily}; }`,
    `.nodeLabel, .node .label, .actor, .statediagram-state .nodeLabel, .classTitle { font-weight: 500; }`,
    `.edgeLabel { font-size: 12px; font-weight: 400; color: ${palette.mutedText}; }`,
    `.edgeLabel p { margin: 0; padding: 0; line-height: 1.35; }`,
    `.node rect, .node circle, .node ellipse, .node polygon, .node path, rect.actor, .stateGroup rect, .classGroup rect, rect.er.entityBox, rect.note { stroke-width: 1px; }`,
    `.cluster rect, .statediagram-cluster rect { stroke-width: 1px; }`,
    `.flowchart-link, .edgePath .path, .edge-thickness-normal, .transition, .relation, .messageLine0, .messageLine1 { stroke-width: 1.2px; stroke-linecap: round; stroke-linejoin: round; }`,
    `.edge-pattern-dotted, .edge-pattern-dashed, .messageLine1 { stroke-dasharray: 3.5 3.5; }`,
    `line.actor-line { stroke-width: 1px; stroke-dasharray: 3 3; opacity: 0.65; }`,
    `marker[data-mermaid-chevron="true"] path { fill: none !important; stroke: ${palette.lineColor} !important; stroke-width: 1.35px !important; stroke-linecap: round !important; stroke-linejoin: round !important; stroke-dasharray: none !important; }`,
    `.edgeLabel[data-mermaid-edge-pill="true"] foreignObject { overflow: visible; }`,
    `.edgeLabel[data-mermaid-edge-pill="true"] .labelBkg { background-color: ${palette.edgeLabelFill} !important; border: 1px solid ${palette.edgeLabelBorder}; border-radius: 999px; padding: 1px 9px; display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; }`,
    `.edgeLabel[data-mermaid-edge-pill="true"] rect { fill: ${palette.edgeLabelFill}; stroke: ${palette.edgeLabelBorder}; stroke-width: 1px; }`,
  ].join("\n");
}

export function buildMermaidRenderConfig(
  palette: MermaidPalette,
  options?: {
    useElk?: boolean;
    securityConfig?: Record<string, unknown>;
  },
) {
  return {
    startOnLoad: false,
    ...(options?.securityConfig ?? {
      securityLevel: "strict" as const,
      suppressErrorRendering: true,
    }),
    theme: "base" as const,
    layout: options?.useElk ? "elk" : "dagre",
    elk: {
      mergeEdges: false,
      nodePlacementStrategy: "BRANDES_KOEPF" as const,
    },
    flowchart: {
      htmlLabels: true,
      curve: "rounded" as const,
      padding: 18,
      nodeSpacing: 44,
      rankSpacing: 52,
      wrappingWidth: 240,
    },
    state: {
      padding: 14,
      dividerMargin: 12,
    },
    sequence: {
      actorMargin: 48,
      boxMargin: 12,
      messageMargin: 38,
      mirrorActors: true,
      useMaxWidth: true,
    },
    themeVariables: {
      darkMode: palette.mode === "dark",
      fontFamily: palette.fontFamily,
      fontSize: "14px",
      background: palette.canvasBg,
      mainBkg: palette.nodeFill,
      primaryColor: palette.nodeFill,
      primaryTextColor: palette.nodeText,
      primaryBorderColor: palette.nodeBorder,
      secondaryColor: palette.secondaryFill,
      secondaryTextColor: palette.nodeText,
      secondaryBorderColor: palette.nodeBorder,
      tertiaryColor: palette.tertiaryFill,
      tertiaryTextColor: palette.nodeText,
      tertiaryBorderColor: palette.nodeBorder,
      lineColor: palette.lineColor,
      textColor: palette.nodeText,
      nodeBorder: palette.nodeBorder,
      clusterBkg: palette.clusterFill,
      clusterBorder: palette.clusterBorder,
      defaultLinkColor: palette.lineColor,
      titleColor: palette.nodeText,
      edgeLabelBackground: palette.edgeLabelFill,
      arrowheadColor: palette.lineColor,
      transitionColor: palette.lineColor,
      transitionLabelColor: palette.mutedText,
      actorBkg: palette.nodeFill,
      actorBorder: palette.nodeBorder,
      actorTextColor: palette.nodeText,
      actorLineColor: palette.lineColor,
      signalColor: palette.lineColor,
      signalTextColor: palette.nodeText,
      labelBoxBkgColor: palette.secondaryFill,
      labelBoxBorderColor: palette.nodeBorder,
      labelTextColor: palette.nodeText,
      loopTextColor: palette.mutedText,
      noteBkgColor: palette.noteFill,
      noteBorderColor: palette.noteBorder,
      noteTextColor: palette.nodeText,
      activationBkgColor: palette.tertiaryFill,
      activationBorderColor: palette.nodeBorder,
      sequenceNumberColor: palette.nodeText,
      attributeBackgroundColorOdd: palette.canvasBg,
      attributeBackgroundColorEven: palette.secondaryFill,
      sectionBkgColor: palette.secondaryFill,
      altSectionBkgColor: palette.canvasBg,
      sectionBkgColor2: palette.tertiaryFill,
      taskBkgColor: palette.nodeFill,
      taskBorderColor: palette.nodeBorder,
      taskTextColor: palette.nodeText,
      taskTextDarkColor: palette.nodeText,
      taskTextOutsideColor: palette.nodeText,
      activeTaskBkgColor: palette.tertiaryFill,
      activeTaskBorderColor: palette.accent,
      doneTaskBkgColor: palette.secondaryFill,
      doneTaskBorderColor: palette.nodeBorder,
      gridColor: palette.clusterBorder,
      todayLineColor: palette.accent,
      pieStrokeColor: palette.canvasBg,
      pieStrokeWidth: "1.5px",
      pieOpacity: "0.94",
      pieTitleTextColor: palette.nodeText,
      pieLegendTextColor: palette.nodeText,
      ...buildIndexedScaleVariables(palette),
    },
    themeCSS: buildMermaidThemeCss(palette),
  };
}

function readNumericAttr(element: Element, name: string): number | null {
  const raw = element.getAttribute(name);
  if (raw === null || raw.trim() === "") return null;
  const num = Number(raw);
  return Number.isFinite(num) ? num : null;
}

function applyRoundedCorners(
  rect: Element,
  radius: number,
  minW: number,
  minH: number,
): void {
  if (rect.matches(SKIP_ROUNDING_SELECTOR)) return;
  const width = readNumericAttr(rect, "width");
  const height = readNumericAttr(rect, "height");
  if ((width !== null && width < minW) || (height !== null && height < minH)) {
    return;
  }

  const existingRx = readNumericAttr(rect, "rx");
  if (existingRx !== null && existingRx >= radius) return;

  let effectiveRadius = radius;
  if (width !== null) {
    effectiveRadius = Math.min(effectiveRadius, Math.floor(width / 2));
  }
  if (height !== null) {
    effectiveRadius = Math.min(effectiveRadius, Math.floor(height / 2));
  }
  if (effectiveRadius <= 0) return;

  const value = String(effectiveRadius);
  rect.setAttribute("rx", value);
  rect.setAttribute("ry", value);
}

function rewriteMarkerAsChevron(
  marker: Element,
  direction: "start" | "end",
): void {
  const currentOrient = marker.getAttribute("orient");
  marker.setAttribute("viewBox", "0 0 10 10");
  marker.setAttribute("markerWidth", "9");
  marker.setAttribute("markerHeight", "9");
  marker.setAttribute("markerUnits", "userSpaceOnUse");
  marker.setAttribute("refX", direction === "end" ? "7.2" : "2.8");
  marker.setAttribute("refY", "5");
  marker.setAttribute(
    "orient",
    direction === "end" && currentOrient === "auto-start-reverse"
      ? "auto-start-reverse"
      : "auto",
  );
  marker.setAttribute("data-mermaid-chevron", "true");

  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute(
    "d",
    direction === "end" ? "M 2.2 1.8 L 7.2 5 L 2.2 8.2" : "M 7.8 1.8 L 2.8 5 L 7.8 8.2",
  );
  path.setAttribute("class", "arrowMarkerPath");
  path.setAttribute("fill", "none");
  marker.replaceChildren(path);
}

function parseSvgElement(svg: string): SVGSVGElement {
  const template = document.createElement("template");
  template.innerHTML = svg;
  const root = template.content.firstElementChild;
  if (
    template.content.childElementCount !== 1 ||
    root?.localName !== "svg" ||
    root.namespaceURI !== SVG_NS
  ) {
    throw new Error("Invalid Mermaid SVG");
  }
  return root as SVGSVGElement;
}

function parsePositivePx(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.endsWith("%")) return null;
  const match = /^([+-]?\d+(?:\.\d+)?)(?:px)?$/iu.exec(trimmed);
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) && value > 0 ? value : null;
}

export function extractMermaidSvgNaturalWidth(svg: string): number | null {
  try {
    const root = parseSvgElement(svg);
    const viewBox = root.getAttribute("viewBox");
    if (viewBox) {
      const parts = viewBox
        .trim()
        .split(/[\s,]+/u)
        .map(Number);
      if (
        parts.length === 4 &&
        parts.every(Number.isFinite) &&
        parts[2] > 0
      ) {
        return Math.ceil(parts[2]);
      }
    }
    const maxWidth = parsePositivePx(root.style?.maxWidth);
    if (maxWidth !== null) return Math.ceil(maxWidth);
    const attrWidth = parsePositivePx(root.getAttribute("width"));
    if (attrWidth !== null) return Math.ceil(attrWidth);
    return null;
  } catch {
    return null;
  }
}

export function enhanceMermaidSvg(svg: string): string {
  const root = parseSvgElement(svg);

  root.style?.removeProperty("max-width");
  root.style?.removeProperty("width");
  root.style?.removeProperty("height");
  if (root.getAttribute("style")?.trim() === "") {
    root.removeAttribute("style");
  }
  if (root.hasAttribute("viewBox")) {
    root.removeAttribute("height");
  }

  for (const rule of ROUNDED_RECT_RULES) {
    for (const rect of root.querySelectorAll(rule.selector)) {
      applyRoundedCorners(rect, rule.radius, rule.minW, rule.minH);
    }
  }

  for (const marker of root.querySelectorAll("marker[id]")) {
    const id = marker.getAttribute("id") || "";
    if (END_ARROW_MARKER_PATTERN.test(id)) {
      rewriteMarkerAsChevron(marker, "end");
    } else if (START_ARROW_MARKER_PATTERN.test(id)) {
      rewriteMarkerAsChevron(marker, "start");
    }
  }

  for (const label of root.querySelectorAll(".edgeLabel")) {
    if (!(label.textContent || "").trim()) continue;
    label.setAttribute("data-mermaid-edge-pill", "true");
    for (const fo of label.querySelectorAll("foreignObject")) {
      fo.setAttribute("overflow", "visible");
    }
    for (const rect of label.querySelectorAll("rect")) {
      applyRoundedCorners(rect, 10, 12, 10);
    }
  }

  return root.outerHTML;
}

export function ensureMermaidElkRegistered(mermaidInstance: {
  registerLayoutLoaders?: (loaders: LayoutLoaderDefinition[]) => void;
}): Promise<boolean> {
  if (
    typeof __AI_CHAT_HOST_DIAGRAMS__ !== "undefined" &&
    __AI_CHAT_HOST_DIAGRAMS__
  ) {
    return Promise.resolve(false);
  }
  if (
    !mermaidInstance ||
    typeof mermaidInstance.registerLayoutLoaders !== "function"
  ) {
    return Promise.resolve(false);
  }

  const cached = elkRegistrationCache.get(mermaidInstance);
  if (cached) return cached;

  const pending = import("@mermaid-js/layout-elk")
    .then((mod) => {
      const loaders = (mod as { default?: unknown }).default ?? mod;
      if (!Array.isArray(loaders)) return false;
      mermaidInstance.registerLayoutLoaders?.(loaders as LayoutLoaderDefinition[]);
      return true;
    })
    .catch(() => false);

  elkRegistrationCache.set(mermaidInstance, pending);
  return pending;
}
