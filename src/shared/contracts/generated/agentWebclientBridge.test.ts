import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import {
  AGENT_WEBCLIENT_BRIDGE_VERSION,
  AGENT_WEBCLIENT_PLATFORM_FRAME_PORT_GLOBAL,
  AGENT_WEBCLIENT_PLATFORM_FRAME_PORT_TRANSPORT_VERSION,
  AGENT_WEBCLIENT_WORKPANEL_BRIDGE_GLOBAL,
  AGENT_WEBCLIENT_COMPOSER_DRAFT_ACTION,
  AGENT_WEBCLIENT_WORKPANEL_DOCUMENT_EDIT_MODE_ACTION,
  AGENT_WEBCLIENT_WORKPANEL_DOCUMENT_EDIT_MODE_VERSION,
  AGENT_WEBCLIENT_WORKPANEL_BTW_ACTION,
  AGENT_WEBCLIENT_WORKPANEL_BTW_VERSION,
  AGENT_WEBCLIENT_WORKPANEL_PREVIEW_REVIEW_ACTION,
  AGENT_WEBCLIENT_WORKPANEL_RESOURCE_DOWNLOAD_ACTION,
  AGENT_WEBCLIENT_WORKPANEL_RESOURCE_DOWNLOAD_VERSION,
  isAgentWebclientSurfaceKind,
  parseAgentWebclientWorkPanelFileLocationAction,
  parseAgentWebclientVisualSnapshot,
} from "./agentWebclientBridge";

describe("generated Agent WebClient bridge contract", () => {
  it("keeps the canonical versions, globals and action names", () => {
    expect(AGENT_WEBCLIENT_BRIDGE_VERSION).toBe(6);
    expect(AGENT_WEBCLIENT_PLATFORM_FRAME_PORT_TRANSPORT_VERSION).toBe(2);
    expect(AGENT_WEBCLIENT_PLATFORM_FRAME_PORT_GLOBAL).toBe(
      "__AGENT_WEBCLIENT_PLATFORM_FRAME_PORT__",
    );
    expect(AGENT_WEBCLIENT_WORKPANEL_BRIDGE_GLOBAL).toBe(
      "__AGENT_WEBCLIENT_WORKPANEL_BRIDGE__",
    );
    expect(AGENT_WEBCLIENT_WORKPANEL_RESOURCE_DOWNLOAD_ACTION).toBe(
      "workPanel.resource.downloadCurrent",
    );
    expect(AGENT_WEBCLIENT_WORKPANEL_RESOURCE_DOWNLOAD_VERSION).toBe(1);
    expect(AGENT_WEBCLIENT_WORKPANEL_PREVIEW_REVIEW_ACTION).toBe(
      "workPanel.previewReview.dispatch",
    );
    expect(AGENT_WEBCLIENT_WORKPANEL_DOCUMENT_EDIT_MODE_ACTION).toBe(
      "workPanel.document.editMode",
    );
    expect(AGENT_WEBCLIENT_WORKPANEL_DOCUMENT_EDIT_MODE_VERSION).toBe(1);
    expect(AGENT_WEBCLIENT_WORKPANEL_BTW_ACTION).toBe(
      "workPanel.btw.dispatch",
    );
    expect(AGENT_WEBCLIENT_WORKPANEL_BTW_VERSION).toBe(1);
    expect(AGENT_WEBCLIENT_COMPOSER_DRAFT_ACTION).toBe(
      "workPanel.composer.insertDraft",
    );
    expect(isAgentWebclientSurfaceKind("agent-management")).toBe(true);
  });

  it("accepts only versioned file locations with positive integer lines and revisions", () => {
    const action = {
      action: "workPanel.file.revealLine",
      version: 1,
      targetKey: "file:agent:src/shell_bash.yml",
      line: 13,
      revision: 2,
    };
    expect(parseAgentWebclientWorkPanelFileLocationAction(action)).toEqual(action);
    for (const invalid of [
      { ...action, line: 0 },
      { ...action, line: 13.5 },
      { ...action, revision: 0 },
      { ...action, version: 2 },
      { ...action, targetKey: "resource:other" },
      { ...action, extra: true },
    ]) {
      expect(parseAgentWebclientWorkPanelFileLocationAction(invalid)).toBeNull();
    }
  });

  it("retains pinned skin visuals", () => {
    const snapshot = {
      schemaVersion: "1.1", revision: 1,
      resourceSet: "12345678-1234-1234-1234-123456789012",
      visuals: { images: { "heading.pinned.zh-CN": "heading.pinned.zh-CN", "heading.pinned.en-US": "heading.pinned.en-US" }, styles: {} },
    };
    expect(parseAgentWebclientVisualSnapshot(snapshot)).toEqual(snapshot);
  });

  it("rejects the retired selection window role and accepts ordinary side chat", () => {
    expect(isAgentWebclientSurfaceKind("agent-selection-explain")).toBe(false);
    expect(isAgentWebclientSurfaceKind("agent-btw")).toBe(true);
  });

  it("accepts CRLF mirrors but rejects matching copies with the source hash removed", () => {
    const fixtureRoot = mkdtempSync(join(tmpdir(), "agent-webclient-contract-"));
    try {
      const script = "scripts/check-agent-webclient-contract.js";
      const vendored = join(fixtureRoot, "src/shared/contracts/generated/agentWebclientBridge.ts");
      const mirror = join(fixtureRoot, "desktop-mirror.ts");
      const source = readFileSync(join(__dirname, "agentWebclientBridge.ts"), "utf8");
      const crlf = source.replace(/\r?\n/gu, "\r\n");
      mkdirSync(dirname(vendored), { recursive: true });
      cpSync(join(__dirname, "../../../..", script), join(fixtureRoot, script));

      const check = (content: string) => {
        writeFileSync(vendored, content);
        writeFileSync(mirror, content);
        return spawnSync(process.execPath, [script], {
          cwd: fixtureRoot,
          env: { ...process.env, AGENT_WEBCLIENT_CONTRACT_PATH: mirror },
        }).status;
      };
      expect(check(crlf)).toBe(0);
      expect(check(crlf.replace(/^\/\/ sha256:[a-f0-9]{64}$/mu, ""))).toBe(1);
    } finally {
      rmSync(fixtureRoot, { recursive: true, force: true });
    }
  });

  it("checks a release against the source checkout and fails for a missing explicit mirror", () => {
    const fixture = mkdtempSync(join(tmpdir(), "agent-webclient-mirror-"));
    try {
      const script = join(__dirname, "../../../../scripts/check-agent-webclient-contract.js");
      const check = (mirror: string) => spawnSync(process.execPath, [script], {
        cwd: tmpdir(),
        encoding: "utf8",
        env: {
          ...process.env,
          AGENT_WEBCLIENT_BUILD_SOURCE_ROOT: join(fixture, "source"),
          AGENT_WEBCLIENT_CONTRACT_PATH: mirror,
        },
      });
      const missing = check("../mirror.ts");
      expect(missing.status).toBe(1);
      expect(missing.stderr).toContain("Configured Desktop contract mirror is missing");
      const optional = check("");
      expect(optional.status).toBe(0);
      expect(optional.stderr).toContain("comparison skipped");
      expect(optional.stdout).not.toContain("synchronized");
      const path = join(fixture, "mirror.ts");
      writeFileSync(path, "mismatched contract");
      expect(check("../mirror.ts").status).toBe(1);
      cpSync(join(__dirname, "agentWebclientBridge.ts"), path);
      expect(check("../mirror.ts").status).toBe(0);
    } finally {
      rmSync(fixture, { recursive: true, force: true });
    }
  });
});
