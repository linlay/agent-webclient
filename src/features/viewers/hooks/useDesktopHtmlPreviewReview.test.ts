/** @jest-environment jsdom */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildDesktopHtmlPreviewDocument } from "@/features/viewers/hooks/useDesktopHtmlPreviewReview";

describe("Desktop HTML preview review bridge", () => {
  it("injects the bridge before artifact CSP while preserving the document", () => {
    const source = "<!doctype html><html><head><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'self'\"></head><body><main>Dashboard</main></body></html>";
    const result = buildDesktopHtmlPreviewDocument(
      source,
      "artifacts/run_01/dashboard.html",
      "review-token",
    );

    expect(result).toContain("<base href=\"artifacts/run_01/dashboard.html\">");
    expect(result).toContain("agent-webclient:desktop-html-review:action");
    expect(result).toContain("document.elementsFromPoint");
    expect(result).toContain("<main>Dashboard</main>");
    expect(result.indexOf("agent-webclient:desktop-html-review:action")).toBeLessThan(
      result.indexOf("Content-Security-Policy"),
    );
  });

  it("syncs the desktop overlay only for the parent and current token", () => {
    const frame = document.createElement("iframe");
    document.body.appendChild(frame);
    const post = jest.spyOn(window, "postMessage").mockImplementation(() => {});
    try {
      const child = frame.contentWindow! as Window & typeof globalThis;
      const html = buildDesktopHtmlPreviewDocument(
        '<div id="__agent_webclient_html_review_overlay__"></div><main>Example</main>',
        "", "review-token",
      );
      child.document.write(html);
      child.document.close();
      child.eval(child.document.scripts[0].textContent!);
      const dispatch = (source: Window, token: string) => {
        child.dispatchEvent(new child.MessageEvent("message", {
          source,
          data: {
            type: "agent-webclient:desktop-html-review:action", token, enabled: true,
            annotations: [{ kind: "html-element", id: "missing", number: 1, fullXPath: "/html/body/aside" }],
          },
        }));
      };
      dispatch(child, "review-token");
      dispatch(window, "wrong-token");
      expect(post).not.toHaveBeenCalled();
      dispatch(window, "review-token");
      const overlay = child.document.getElementById("__agent_webclient_desktop_html_review_overlay__")!;
      expect(overlay.firstElementChild).not.toBeNull();
      expect(child.document.getElementById("__agent_webclient_html_review_overlay__")!.childElementCount).toBe(0);
      const envelope = { type: "agent-webclient:desktop-html-review:event", token: "review-token" };
      expect(post).toHaveBeenCalledWith({
        ...envelope, payload: { event: "annotation-invalid", annotationId: "missing", reason: "xpath_unresolved" },
      }, "*");
      expect(post).toHaveBeenCalledWith({
        ...envelope, payload: expect.objectContaining({ event: "ready", kind: "html" }),
      }, "*");
    } finally {
      post.mockRestore();
      frame.remove();
    }
  });

  it("wraps an HTML fragment without granting same-origin sandbox access", () => {
    const result = buildDesktopHtmlPreviewDocument(
      "<section>Summary</section>",
      "",
      "review-token",
    );

    expect(result).toMatch(/^<!doctype html><html><head><script>/u);
    expect(result).toContain("<body><section>Summary</section></body>");
    expect(result).not.toContain("allow-same-origin");
  });

  it("publishes edit capability before the srcDoc iframe load completes", () => {
    const source = readFileSync(
      join(__dirname, "useDesktopHtmlPreviewReview.ts"),
      "utf8",
    );

    expect(source).toContain("const available = current.enabled && current.html !== null;");
    expect(source).not.toContain("current.html !== null && loadedRef.current");
    expect(source).toContain("emitCapability(`available-${Date.now()}`);");
  });
});
