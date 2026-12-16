/**
 * @jest-environment jsdom
 */
import {
  MERMAID_PNG_FILENAME,
  computeExportScale,
  copyPngBlobToClipboard,
  createMermaidPreviewPayload,
  downloadPngBlobInBrowser,
  prepareStandaloneSvg,
} from "./mermaidExport";

describe("mermaidExport", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe("computeExportScale", () => {
    it("uses 2x scale for normal dimensions and clamps oversized diagrams to maxDimension", () => {
      expect(computeExportScale(800, 600)).toBe(2);
      expect(computeExportScale(4096, 1000)).toBe(1);
      expect(computeExportScale(8192, 2000)).toBe(0.5);
    });
  });

  describe("prepareStandaloneSvg", () => {
    it("injects namespaces, explicit dimensions, and valid XML foreignObject markup", () => {
      const input =
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320.4 180.2" style="width: 100%; max-width: none; height: auto;"><g><foreignObject width="100" height="40"><div xmlns="http://www.w3.org/1999/xhtml"><p>line1<br>line2</p></div></foreignObject></g></svg>';

      const result = prepareStandaloneSvg(input);
      expect(result.width).toBe(321);
      expect(result.height).toBe(181);
      expect(result.xml).toContain('xmlns="http://www.w3.org/2000/svg"');
      expect(result.xml).toContain('width="321"');
      expect(result.xml).toContain('height="181"');
      expect(result.xml).toMatch(/<br\s*\/>/u);
      expect(result.xml).not.toContain("max-width");
    });
  });

  describe("copyPngBlobToClipboard", () => {
    const originalClipboard = navigator.clipboard;
    const originalClipboardItem = (globalThis as { ClipboardItem?: unknown })
      .ClipboardItem;

    afterEach(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: originalClipboard,
      });
      if (originalClipboardItem === undefined) {
        delete (globalThis as { ClipboardItem?: unknown }).ClipboardItem;
      } else {
        Object.defineProperty(globalThis, "ClipboardItem", {
          configurable: true,
          value: originalClipboardItem,
        });
      }
    });

    it("writes an image/png ClipboardItem when supported", async () => {
      const write = jest.fn().mockResolvedValue(undefined);
      const createdItems: Array<Record<string, unknown>> = [];
      class FakeClipboardItem {
        constructor(items: Record<string, unknown>) {
          createdItems.push(items);
        }
      }

      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: { write },
      });
      Object.defineProperty(globalThis, "ClipboardItem", {
        configurable: true,
        value: FakeClipboardItem,
      });

      const blob = new Blob(["png"], { type: "image/png" });
      await copyPngBlobToClipboard(async () => blob);

      expect(write).toHaveBeenCalledTimes(1);
      expect(createdItems).toHaveLength(1);
      await expect(
        createdItems[0]["image/png"] as Promise<Blob>,
      ).resolves.toBe(blob);
    });

    it("throws when clipboard image write is unsupported", async () => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: undefined,
      });
      await expect(
        copyPngBlobToClipboard(async () => new Blob(["png"])),
      ).rejects.toThrow("Image clipboard is unavailable");
    });
  });

  describe("downloadPngBlobInBrowser", () => {
    it("clicks a temporary anchor with the diagram filename and revokes the object URL", () => {
      jest.useFakeTimers();
      const createObjectURL = jest.fn(() => "blob:mermaid-test");
      const revokeObjectURL = jest.fn();
      const origCreate = URL.createObjectURL;
      const origRevoke = URL.revokeObjectURL;
      URL.createObjectURL = createObjectURL;
      URL.revokeObjectURL = revokeObjectURL;

      const clickSpy = jest
        .spyOn(HTMLAnchorElement.prototype, "click")
        .mockImplementation(() => undefined);

      try {
        const blob = new Blob(["png"], { type: "image/png" });
        downloadPngBlobInBrowser(blob);

        expect(createObjectURL).toHaveBeenCalledWith(blob);
        expect(clickSpy).toHaveBeenCalledTimes(1);
        const anchor = clickSpy.mock.instances[0] as HTMLAnchorElement;
        expect(anchor.getAttribute("download")).toBe(MERMAID_PNG_FILENAME);
        expect(anchor.getAttribute("href")).toBe("blob:mermaid-test");

        jest.runAllTimers();
        expect(revokeObjectURL).toHaveBeenCalledWith("blob:mermaid-test");
      } finally {
        URL.createObjectURL = origCreate;
        URL.revokeObjectURL = origRevoke;
        jest.useRealTimers();
      }
    });
  });

  describe("createMermaidPreviewPayload", () => {
    it("builds a self-contained SVG data URL payload with dimensions and background", () => {
      const payload = createMermaidPreviewPayload(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180"><rect width="100" height="40"/></svg>',
        "#EDF3ED",
      );

      expect(payload.mimeType).toBe("image/svg+xml");
      expect(payload.width).toBe(320);
      expect(payload.height).toBe(180);
      expect(payload.backgroundColor).toBe("#EDF3ED");
      expect(payload.dataUrl.startsWith("data:image/svg+xml;charset=utf-8,")).toBe(
        true,
      );
      expect(decodeURIComponent(payload.dataUrl)).toContain(
        'xmlns="http://www.w3.org/2000/svg"',
      );
    });
  });
});
