/**
 * @jest-environment jsdom
 */
import {
  buildMermaidRenderConfig,
  enhanceMermaidSvg,
  extractMermaidSvgNaturalWidth,
  readDocumentMermaidPalette,
} from "./mermaidStyle";

const HEX_COLOR_PATTERN = /^#[0-9a-f]{6}$/u;

describe("mermaidStyle", () => {
  afterEach(() => {
    delete document.documentElement.dataset.theme;
    delete document.documentElement.dataset.skin;
    document.documentElement.removeAttribute("style");
  });

  describe("readDocumentMermaidPalette", () => {
    it("returns concrete #rrggbb hex colors for light and dark defaults", () => {
      const light = readDocumentMermaidPalette("light");
      const dark = readDocumentMermaidPalette("dark");

      for (const palette of [light, dark]) {
        expect(palette.canvasBg).toMatch(HEX_COLOR_PATTERN);
        expect(palette.nodeFill).toMatch(HEX_COLOR_PATTERN);
        expect(palette.nodeBorder).toMatch(HEX_COLOR_PATTERN);
        expect(palette.nodeText).toMatch(HEX_COLOR_PATTERN);
        expect(palette.mutedText).toMatch(HEX_COLOR_PATTERN);
        expect(palette.lineColor).toMatch(HEX_COLOR_PATTERN);
        expect(palette.clusterFill).toMatch(HEX_COLOR_PATTERN);
        expect(palette.clusterBorder).toMatch(HEX_COLOR_PATTERN);
        expect(palette.secondaryFill).toMatch(HEX_COLOR_PATTERN);
        expect(palette.tertiaryFill).toMatch(HEX_COLOR_PATTERN);
        expect(palette.edgeLabelFill).toMatch(HEX_COLOR_PATTERN);
        expect(palette.edgeLabelBorder).toMatch(HEX_COLOR_PATTERN);
        expect(palette.noteFill).toMatch(HEX_COLOR_PATTERN);
        expect(palette.noteBorder).toMatch(HEX_COLOR_PATTERN);
        expect(palette.accent).toMatch(HEX_COLOR_PATTERN);
        expect(palette.scale).toHaveLength(8);
        for (const color of palette.scale) {
          expect(color).toMatch(HEX_COLOR_PATTERN);
        }
      }
      expect(light.key).not.toBe(dark.key);
    });

    it("reflects skin CSS variables from documentElement", () => {
      document.documentElement.dataset.theme = "light";
      document.documentElement.dataset.skin = "mist";
      document.documentElement.style.setProperty("--bg-base", "#EDF3ED");
      document.documentElement.style.setProperty("--ink", "#233C33");
      document.documentElement.style.setProperty("--accent", "#287653");
      const mist = readDocumentMermaidPalette();

      document.documentElement.dataset.skin = "gold";
      document.documentElement.style.setProperty("--bg-base", "#F5F2EB");
      document.documentElement.style.setProperty("--ink", "#3F3620");
      document.documentElement.style.setProperty("--accent", "#946400");
      const gold = readDocumentMermaidPalette();

      expect(mist.nodeFill).not.toBe(gold.nodeFill);
      expect(mist.nodeBorder).not.toBe(gold.nodeBorder);
      expect(mist.lineColor).not.toBe(gold.lineColor);
      expect(mist.key).not.toBe(gold.key);
    });

    it("does not leak opposite-theme document CSS variables when forcedMode is specified", () => {
      document.documentElement.dataset.theme = "dark";
      document.documentElement.style.setProperty("--bg-base", "#142A22");
      document.documentElement.style.setProperty("--ink", "#E3EEE4");
      document.documentElement.style.setProperty("--accent", "#83C79A");

      const forcedLight = readDocumentMermaidPalette("light");
      expect(forcedLight.mode).toBe("light");
      expect(forcedLight.canvasBg).toBe("#ffffff");
      expect(forcedLight.nodeText).toBe("#1d2129");
    });
  });

  describe("buildMermaidRenderConfig", () => {
    it("configures base theme, rounded curve, elk options, and themeCSS hooks", () => {
      const palette = readDocumentMermaidPalette("dark");
      const elkConfig = buildMermaidRenderConfig(palette, { useElk: true });
      const dagreConfig = buildMermaidRenderConfig(palette, { useElk: false });

      expect(elkConfig.theme).toBe("base");
      expect(elkConfig.layout).toBe("elk");
      expect(dagreConfig.layout).toBe("dagre");
      expect(elkConfig.flowchart.curve).toBe("rounded");
      expect(elkConfig.elk.mergeEdges).toBe(false);
      expect(elkConfig.themeVariables.darkMode).toBe(true);
      expect(elkConfig.themeCSS).toContain('data-mermaid-chevron="true"');
      expect(elkConfig.themeCSS).toContain('data-mermaid-edge-pill="true"');
    });
  });

  describe("enhanceMermaidSvg", () => {
    it("rounds node/cluster/note/task rects while preserving stadium shapes, ER attribute rows, and tiny rects", () => {
      const input = [
        '<svg xmlns="http://www.w3.org/2000/svg">',
        '<g class="node"><rect class="basic" width="120" height="44" rx="0" ry="0" /></g>',
        '<g class="node"><rect class="basic" width="120" height="40" rx="20" ry="20" /></g>',
        '<g class="node"><rect class="label-container" width="14" height="14" /></g>',
        '<g class="cluster"><rect width="240" height="160" /></g>',
        '<rect class="actor" width="110" height="42" />',
        '<rect class="er entityBox" width="140" height="80" />',
        '<rect class="er attributeBoxOdd" width="140" height="22" />',
        '<rect class="er attributeBoxEven" width="140" height="22" />',
        '<rect class="note" width="120" height="40" />',
        '<rect class="task" width="80" height="20" />',
        "</svg>",
      ].join("");

      const output = enhanceMermaidSvg(input);
      const template = document.createElement("template");
      template.innerHTML = output;
      const root = template.content.firstElementChild!;

      const nodes = root.querySelectorAll(".node rect");
      expect(nodes[0].getAttribute("rx")).toBe("12");
      expect(nodes[0].getAttribute("ry")).toBe("12");
      expect(nodes[1].getAttribute("rx")).toBe("20");
      expect(nodes[2].getAttribute("rx")).toBeNull();

      expect(root.querySelector(".cluster rect")?.getAttribute("rx")).toBe("14");
      expect(root.querySelector("rect.actor")?.getAttribute("rx")).toBe("10");
      expect(root.querySelector("rect.entityBox")?.getAttribute("rx")).toBe("10");
      expect(root.querySelector("rect.attributeBoxOdd")?.getAttribute("rx")).toBeNull();
      expect(root.querySelector("rect.attributeBoxEven")?.getAttribute("rx")).toBeNull();
      expect(root.querySelector("rect.note")?.getAttribute("rx")).toBe("8");
      expect(root.querySelector("rect.task")?.getAttribute("rx")).toBe("4");
    });

    it("rewrites directional markers as open chevrons and leaves semantic markers intact", () => {
      const input = [
        '<svg xmlns="http://www.w3.org/2000/svg"><defs>',
        '<marker id="m1_flowchart-v2-pointEnd"><path d="M 0 0 L 10 5 L 0 10 z" /></marker>',
        '<marker id="m1_flowchart-v2-pointStart"><path d="M 0 5 L 10 10 L 10 0 z" /></marker>',
        '<marker id="m1_flowchart-v2-pointEnd-margin"><path d="M 0 0 L 11.5 7 L 0 14 z" /></marker>',
        '<marker id="m1_flowchart-v2-pointStart-margin"><polygon points="0,7 11.5,14 11.5,0" /></marker>',
        '<marker id="m1_stateDiagram-barbEnd"><path d="M 19,7 L9,13 L14,7 L9,1 Z" /></marker>',
        '<marker id="m1_class-dependencyEnd"><path d="M 19,7 L9,13" /></marker>',
        '<marker id="seq1-arrowhead" orient="auto-start-reverse"><path d="M -1 0 L 10 5 L 0 10 z" /></marker>',
        '<marker id="m1_class-extensionEnd"><path d="M 1,1 L 18,7 L 1,13 Z" /></marker>',
        '<marker id="m1_class-aggregationStart"><path d="M 18,7 L9,13 L1,7 L9,1 Z" /></marker>',
        '<marker id="m1_class-compositionEnd"><path d="M 18,7 L9,13 L1,7 L9,1 Z" /></marker>',
        '<marker id="m1_flowchart-v2-circleEnd"><circle cx="5" cy="5" r="5" /></marker>',
        '<marker id="m1_flowchart-v2-crossEnd"><path d="M 1,1 l 9,9" /></marker>',
        '<marker id="m1_er-onlyOneEnd"><path d="M3,0 L3,18" /></marker>',
        '<marker id="m1_er-oneOrMoreStart"><path d="M0,18 L18,9" /></marker>',
        "</defs></svg>",
      ].join("");

      const output = enhanceMermaidSvg(input);
      const template = document.createElement("template");
      template.innerHTML = output;
      const root = template.content.firstElementChild!;

      for (const id of [
        "m1_flowchart-v2-pointEnd",
        "m1_flowchart-v2-pointStart",
        "m1_flowchart-v2-pointEnd-margin",
        "m1_flowchart-v2-pointStart-margin",
        "m1_stateDiagram-barbEnd",
        "m1_class-dependencyEnd",
        "seq1-arrowhead",
      ]) {
        const marker = root.querySelector(`[id="${id}"]`);
        expect(marker?.getAttribute("data-mermaid-chevron")).toBe("true");
        const path = marker?.querySelector("path");
        expect(path?.getAttribute("fill")).toBe("none");
        expect(marker?.querySelector("polygon")).toBeNull();
      }

      expect(root.querySelector("#seq1-arrowhead")?.getAttribute("orient")).toBe(
        "auto-start-reverse",
      );

      for (const id of [
        "m1_class-extensionEnd",
        "m1_class-aggregationStart",
        "m1_class-compositionEnd",
        "m1_flowchart-v2-circleEnd",
        "m1_flowchart-v2-crossEnd",
        "m1_er-onlyOneEnd",
        "m1_er-oneOrMoreStart",
      ]) {
        const marker = root.querySelector(`[id="${id}"]`);
        expect(marker?.getAttribute("data-mermaid-chevron")).toBeNull();
      }
    });

    it("tags non-empty edgeLabel wrappers as pills and skips empty ones", () => {
      const input = [
        '<svg xmlns="http://www.w3.org/2000/svg">',
        '<g class="edgeLabel"><foreignObject width="60" height="24"><div xmlns="http://www.w3.org/1999/xhtml"><span class="edgeLabel">实时状态</span></div></foreignObject></g>',
        '<g class="edgeLabel"><foreignObject width="0" height="0"><div xmlns="http://www.w3.org/1999/xhtml"><span class="edgeLabel">   </span></div></foreignObject></g>',
        "</svg>",
      ].join("");

      const output = enhanceMermaidSvg(input);
      const template = document.createElement("template");
      template.innerHTML = output;
      const labels = template.content.querySelectorAll("g.edgeLabel");

      expect(labels[0].getAttribute("data-mermaid-edge-pill")).toBe("true");
      expect(
        labels[0].querySelector("foreignObject")?.getAttribute("overflow"),
      ).toBe("visible");
      expect(labels[1].getAttribute("data-mermaid-edge-pill")).toBeNull();
    });

    it("strips inline max-width and fixed height when viewBox is present", () => {
      const input =
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 680 420" width="100%" height="420" style="max-width: 680px;"></svg>';

      const output = enhanceMermaidSvg(input);
      const template = document.createElement("template");
      template.innerHTML = output;
      const svg = template.content.firstElementChild as SVGElement;

      expect(svg.style.maxWidth).toBe("");
      expect(svg.getAttribute("style")).toBeNull();
      expect(svg.getAttribute("height")).toBeNull();
    });
  });

  describe("extractMermaidSvgNaturalWidth", () => {
    it("reads natural width from viewBox, inline max-width, or numeric width attribute", () => {
      expect(
        extractMermaidSvgNaturalWidth(
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 680.4 420" style="max-width: 500px;"></svg>',
        ),
      ).toBe(681);
      expect(
        extractMermaidSvgNaturalWidth(
          '<svg xmlns="http://www.w3.org/2000/svg" width="100%" style="max-width: 540px;"></svg>',
        ),
      ).toBe(540);
      expect(
        extractMermaidSvgNaturalWidth(
          '<svg xmlns="http://www.w3.org/2000/svg" width="460"></svg>',
        ),
      ).toBe(460);
      expect(
        extractMermaidSvgNaturalWidth(
          '<svg xmlns="http://www.w3.org/2000/svg" width="100%"></svg>',
        ),
      ).toBeNull();
    });
  });
});
