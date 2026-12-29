/** @jest-environment jsdom */
import React, { act } from "react";
import { App as AntdApp } from "antd";
import { createRoot, type Root } from "react-dom/client";
import { EngineSessionControls, EngineSessionNotice } from "./EngineSessionControls";
import { useEngineSession } from "../hooks/useEngineSession";
import { copyWebText } from "@/shared/utils/webClipboard";
import { ApiError } from "@/shared/data/api/http";

jest.mock("@/shared/data/api/requests/agentEngine", () => ({
  previewEngineConfig: jest.fn(),
  prepareEngineSession: jest.fn(),
  getEngineSessionConfig: jest.fn(),
  configureEngineSession: jest.fn(),
  getEngineAuthStatus: jest.fn(),
  refreshEngineAuth: jest.fn(),
  startEngineAuth: jest.fn(),
  cancelEngineAuth: jest.fn(),
}));
jest.mock("@/shared/utils/webClipboard", () => ({ copyWebText: jest.fn() }));
let mockScreenText: ((text: string) => void) | undefined;
jest.mock("@/features/terminal/components/TerminalPane", () => ({
  TerminalPane: (props: { isActive: boolean; onScreenText?: (text: string) => void }) => {
    mockScreenText = props.onScreenText;
    return <div data-terminal="login" hidden={!props.isActive} />;
  },
}));
jest.mock("@/shared/i18n", () => ({ useI18n: () => ({
  t: (key: string, params?: Record<string, string>) =>
    params?.host || [key, ...Object.values(params || {})].join(" "),
}) }));

let container: HTMLDivElement;
let root: Root;
let session: ReturnType<typeof useEngineSession>;
const capabilities = {
  configuration: true, permission: true, question: false, resume: true, image: false, file: false,
  planning: false, access_level: false, service_tier: false, steer: false, boolean_config: false,
};
beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  window.matchMedia = jest
    .fn()
    .mockImplementation(() => ({
      matches: false,
      addListener() {},
      removeListener() {},
      addEventListener() {},
      removeEventListener() {},
    }));
});
beforeEach(() => {
  jest.clearAllMocks();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  session = {
    busy: false,
    error: "",
    auth: null,
    terminal: false,
    canSend: true,
    pendingChatId: "chat",
    prepare: jest.fn(),
    refreshAuth: jest.fn(),
    configure: jest.fn(),
    startAuth: jest.fn(),
    cancelAuth: jest.fn(),
    verifyBeforeSend: jest.fn(),
    prepared: {
      chatId: "chat",
      engineId: "any/plugin",
      preparationId: "prepared",
      configRevision: 2,
      capabilities,
      configOptions: [
        {
          id: "vendor-mode",
          category: "mode",
          type: "select",
          name: "Mode",
          currentValue: "read-only",
          choices: [
            { value: "read-only", name: "Read-only" },
            { value: "custom-review", name: "Custom review" },
          ],
        },
        {
          id: "vendor-model",
          category: "model",
          type: "select",
          name: "Model",
          currentValue: "sol",
          choices: [
            { value: "sol", name: "6.1 Sol" },
            { value: "custom-model", name: "Other model" },
          ],
        },
        {
          id: "vendor-thought",
          category: "thought_level",
          type: "select",
          name: "Reasoning effort",
          currentValue: "medium",
          choices: [
            { value: "medium", name: "Medium" },
            { value: "vendor-deep", name: "Deep" },
          ],
        },
      ],
    },
  };
});
afterEach(() => {
  act(() => root.unmount());
  container.remove();
});
async function render(running = false, compact = false) {
  await act(async () =>
    root.render(
      <EngineSessionControls
        session={session}
        engineId="any/plugin"
        running={running}
        compact={compact}
        themeMode="light"
      />,
    ),
  );
}
async function clickText(role: string, text: string) {
  const element = Array.from(
    document.querySelectorAll<HTMLElement>(role === "button" ? "button" : `[role="${role}"]`),
  ).find((el) => el.textContent?.includes(text));
  expect(element).toBeDefined();
  await act(async () => element!.click());
}
const deviceUrl = "https://login.example.com/code/authorize_device?user_code=DEMO-1234";
const devicePrompt = `Opening browser for Example device login: ${deviceUrl}
If the browser did not open, paste the URL above and enter code: DEMO-1234
Code expires in 1800s.
Waiting for authorization to complete…`;

async function showLogin(output: string, authOperationId = "one") {
  session.terminal = true;
  session.auth = { engineId: "any/plugin", state: "authenticating", authOperationId, methods: [] };
  await render();
  await act(async () => mockScreenText?.(output));
}

it("shows a short authorization code, a user-initiated HTTPS link and copy feedback inside the login dialog", async () => {
  jest.mocked(copyWebText).mockResolvedValue(undefined);
  await showLogin(devicePrompt);
  const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
  expect(dialog.textContent).toContain("DEMO-1234");
  expect(dialog.textContent).toContain("login.example.com");
  expect(dialog.textContent).not.toContain("user_code=");
  expect(dialog.querySelector("a")?.getAttribute("href")).toBe(deviceUrl);
  expect(dialog.querySelector("a")?.getAttribute("target")).toBe("_blank");
  expect(dialog.querySelector("a")?.getAttribute("rel")).toBe("noopener noreferrer");
  expect(copyWebText).not.toHaveBeenCalled();
  await clickText("button", "acp.copyDeviceCode");
  expect(copyWebText).toHaveBeenCalledWith("DEMO-1234");
  expect(dialog.textContent).toContain("acp.deviceCodeCopied");
  expect(session.cancelAuth).not.toHaveBeenCalled();
});

it("leaves the code available for manual copy when the clipboard is blocked", async () => {
  jest.mocked(copyWebText).mockRejectedValueOnce(new Error("clipboard blocked"));
  await showLogin(devicePrompt);
  await clickText("button", "acp.copyDeviceCode");
  expect(document.querySelector('[role="alert"]')?.textContent).toContain("acp.deviceCodeCopyFailed");
  expect(document.querySelector("code")?.textContent).toBe("DEMO-1234");
  expect(session.cancelAuth).not.toHaveBeenCalled();
});

it.each([
  "Enter the confirmation code from your browser:",
  devicePrompt.split("\n")[0],
  devicePrompt.replace("https:", "http:"),
  devicePrompt.replace("login.example.com", "example.com@elsewhere.invalid"),
  devicePrompt.replace("?user_code", "?user_code=ABCD-1234&user_code"),
  devicePrompt.replace("enter code: DEMO-1234", "enter code: OTHER-111"),
  devicePrompt.replace("login.example.com", "login.example.com\\@elsewhere.invalid"),
  devicePrompt + "\n" + devicePrompt.replaceAll("DEMO-1234", "DEMO-5678"),
  devicePrompt.replace("DEMO-1234", "DEMO-1234&access_token=secret"),
  devicePrompt + "\nAuthorization failed. Press Enter to retry.",
])("keeps the interactive terminal for a manual, partial or ambiguous prompt %#", async text => {
  await showLogin(text);
  const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
  expect(dialog.querySelector("a")).toBeNull();
  expect(dialog.querySelector<HTMLElement>("[data-terminal]")?.hidden).toBe(false);
  expect(dialog.textContent).not.toContain("secret");
});

it("waits for the first prompt without flashing a blank terminal and accepts keyboard dismissal after a late code", async () => {
  jest.useFakeTimers();
  try {
    await showLogin("");
    const terminal = document.querySelector<HTMLElement>("[data-terminal]")!;
    expect(terminal.hidden).toBe(true);
    expect(document.body.textContent).toContain("acp.startingLogin");
    await act(async () => jest.advanceTimersByTime(1500));
    expect(terminal.hidden).toBe(false);
    terminal.tabIndex = 0;
    terminal.focus();
    await act(async () => mockScreenText?.(devicePrompt));
    expect(terminal.hidden).toBe(true);
    expect(document.activeElement).not.toBe(terminal);
    expect(document.activeElement?.closest('[role="dialog"]')).toBeTruthy();
  } finally {
    jest.useRealTimers();
  }
});

it("keeps one terminal alive through disclosure and drops the code on the next operation", async () => {
  await showLogin(devicePrompt);
  const terminal = document.querySelector<HTMLElement>("[data-terminal]")!;
  expect(terminal.hidden).toBe(true);
  await clickText("button", "acp.terminalDetails");
  expect(terminal.hidden).toBe(false);
  expect(document.querySelector("[data-terminal]")).toBe(terminal);
  await clickText("button", "acp.terminalDetails");
  expect(terminal.hidden).toBe(true);
  await showLogin("Enter your response", "two");
  expect(document.body.textContent).not.toContain("DEMO-1234");
  expect(document.querySelector("a")).toBeNull();
  await clickText("button", "acp.cancelLogin");
  expect(session.cancelAuth).toHaveBeenCalledTimes(1);
});

it("shows non-blocking configuration loading for a new Chat until preview options arrive", async () => {
  const api = jest.requireMock("@/shared/data/api/requests/agentEngine");
  let resolve!: (value: unknown) => void;
  api.previewEngineConfig.mockImplementation((_key: string, refresh: boolean) =>
    refresh
      ? new Promise((done) => {
          resolve = done;
        })
      : Promise.resolve({ data: { engineId: "any/plugin", configOptions: [] } }),
  );
  const options = session.prepared!.configOptions;
  let current!: ReturnType<typeof useEngineSession>;
  function Composer() {
    current = useEngineSession({
      enabled: true,
      active: true,
      engineId: "any/plugin",
      agentKey: "project",
      chatId: "",
      draftChatId: "draft",
      running: false,
    });
    return <EngineSessionControls session={current} engineId="any/plugin" running={false} themeMode="light" />;
  }
  await act(async () => root.render(<Composer />));
  expect(container.querySelector('[role="status"]')?.textContent).toBe("acp.loadingConfig");
  expect(current.busy).toBe(false);
  expect(current.canSend).toBe(true);
  await act(async () => {
    resolve({ data: { engineId: "any/plugin", capabilities, configOptions: options } });
  });
  expect(container.querySelector('[role="status"]')).toBeNull();
  expect(container.textContent).toContain("Read-only");
  expect(container.textContent).toContain("6.1 Sol · Medium");
});

it.each([false, true])(
  "keeps discovery feedback while busy without hiding cached choices (cached=%s)",
  async (cached) => {
    jest.useFakeTimers();
    const api = jest.requireMock("@/shared/data/api/requests/agentEngine");
    const options = session.prepared!.configOptions;
    let refreshes = 0;
    api.previewEngineConfig.mockImplementation((_key: string, refresh: boolean) => {
      if (refresh && ++refreshes === 1)
        return Promise.reject(new ApiError("busy", { data: { errorCode: "engine_busy" } }));
      return Promise.resolve({ data: { engineId: "any/plugin", capabilities, configOptions: refresh || cached ? options : [] } });
    });
    let current!: ReturnType<typeof useEngineSession>;
    function Composer() {
      current = useEngineSession({
        enabled: true,
        active: true,
        engineId: "any/plugin",
        agentKey: "project",
        chatId: "",
        draftChatId: "draft",
        running: false,
      });
      return <EngineSessionControls session={current} engineId="any/plugin" running={false} themeMode="light" />;
    }
    try {
      await act(async () => root.render(<Composer />));
      if (cached) {
        expect(container.querySelector('[role="status"]')).toBeNull();
        expect(container.textContent).toContain("6.1 Sol · Medium");
      } else expect(container.querySelector('[role="status"]')?.textContent).toBe("acp.loadingConfig");
      expect(current.canSend).toBe(true);
      await act(async () => {
        await jest.advanceTimersByTimeAsync(5000);
      });
      expect(container.querySelector('[role="status"]')).toBeNull();
      expect(container.textContent).toContain("6.1 Sol · Medium");
    } finally {
      jest.useRealTimers();
    }
  },
);

function DraftControls() {
  const current = useEngineSession({
    enabled: true,
    active: true,
    engineId: "any/plugin",
    agentKey: "project",
    chatId: "",
    draftChatId: "draft",
    running: false,
  });
  return <EngineSessionControls session={current} engineId="any/plugin" running={false} themeMode="light" />;
}

it.each([
  { status: 503, errorCode: "engine_unavailable", reason: undefined },
  { status: 503, errorCode: "engine_unavailable", reason: "unknown" },
  { status: 503, errorCode: "dependency_missing", reason: "account_read_timeout" },
  { status: 500, errorCode: "engine_unavailable", reason: "account_read_timeout" },
])("keeps the regular retry for other preview failures (%j)", async ({ status, errorCode, reason }) => {
  const api = jest.requireMock("@/shared/data/api/requests/agentEngine");
  api.previewEngineConfig.mockRejectedValue(new ApiError("unavailable", { status, data: { errorCode, reason } }));
  await act(async () => root.render(<DraftControls />));
  expect(container.querySelector('[role="status"]')).toBeNull();
  expect(container.querySelector('[role="alert"]')?.textContent).toBe("acp.connectionFailed");
  expect(container.textContent).toContain("acp.retry");
});

it("explains account read timeouts during preview and prepare, then retries without asking for login", async () => {
  const api = jest.requireMock("@/shared/data/api/requests/agentEngine");
  const timeout = new ApiError("unavailable", {
    status: 503, data: { errorCode: "engine_unavailable", reason: "account_read_timeout" },
  });
  api.previewEngineConfig.mockRejectedValue(timeout);
  api.prepareEngineSession.mockRejectedValueOnce(timeout)
    .mockResolvedValueOnce({ data: { ...session.prepared, chatId: "draft" } });
  await act(async () => root.render(<DraftControls />));
  for (let i = 0; i < 2; i++) {
    const alert = container.querySelector('[role="alert"]');
    expect(alert?.textContent).toBe("acp.accountReadTimeout");
    expect(alert?.getAttribute("aria-label")).toBe("acp.accountReadTimeoutHint");
    expect(container.textContent).not.toContain("acp.login");
    await clickText("button", "acp.retry");
  }
  expect(api.getEngineAuthStatus).not.toHaveBeenCalled();
  expect(container.textContent).toContain("6.1 Sol · Medium");
});

it("does not offer controls when the session omits configuration capability", async () => {
  delete session.prepared!.capabilities;
  await render();
  expect(container.textContent).not.toContain("6.1 Sol");
  expect(container.textContent).not.toContain("Read-only");
  await clickText("button", "acp.moreSettings");
  await clickText("menuitem", "acp.refreshLocalConfig");
  expect(session.refreshAuth).toHaveBeenCalledTimes(1);
});

it("offers model selection with a non-selectable version hint for an unavailable local default", async () => {
  const model = session.prepared!.configOptions[1];
  const unavailableModel = { value: "local-only", cliVersion: "1.7.4", minVersion: "2.3.0" };
  Object.assign(model, { currentValue: unavailableModel.value, unavailableModel });
  session.prepared!.configOptions = [model];
  session.canSend = false;
  await render();
  await clickText("button", "acp.chooseModel");
  const hint = document.querySelector('[role="menuitem"][aria-disabled="true"]');
  expect(hint?.textContent).toContain(unavailableModel.value);
  expect(hint?.textContent).toContain(unavailableModel.cliVersion);
  expect(hint?.textContent).toContain(unavailableModel.minVersion);
  await clickText("menuitem", "Other model");
  expect(session.configure).toHaveBeenCalledWith("vendor-model", "custom-model");
});

it.each([true, false])("shows a reloadable advisory without guessing a minimum version (empty list=%s)", async empty => {
  const model = session.prepared!.configOptions[1];
  const unavailableModel = { value: "not-listed", cliVersion: "4.5.0" };
  Object.assign(model, { unavailableModel }, empty && { currentValue: unavailableModel.value, choices: [] });
  session.prepared!.configOptions = [model];
  await render();
  await clickText("button", empty ? "acp.chooseModel" : "6.1 Sol");
  const hint = document.querySelector('[role="menuitem"][aria-disabled="true"]');
  expect(hint?.textContent).toContain("acp.modelNotListed");
  expect(hint?.textContent).toContain(unavailableModel.value);
  expect(hint?.textContent).toContain(unavailableModel.cliVersion);
  expect(hint?.textContent).not.toContain("acp.modelRequiresUpdate");
  await clickText("menuitem", "acp.refreshLocalConfig");
  expect(session.refreshAuth).toHaveBeenCalledTimes(1);
});

it("groups model and effort in a button menu and submits the plugin's exact config/value", async () => {
  await render();
  expect(container.querySelector('[role="combobox"]')).toBeNull();
  await clickText("button", "6.1 Sol");
  await clickText("menuitem", "Deep");
  expect(session.configure).toHaveBeenCalledWith("vendor-thought", "vendor-deep");
  // The old selection stays visible until Platform confirms the update.
  expect(container.textContent).toContain("Medium");
});

it.each([true, false])("offers local configuration refresh inside the settings menu (models=%s)", async (hasModels) => {
  if (!hasModels) session.prepared!.configOptions = [];
  await render();
  await clickText("button", hasModels ? "6.1 Sol" : "acp.moreSettings");
  await clickText("menuitem", "acp.refreshLocalConfig");
  expect(session.refreshAuth).toHaveBeenCalledTimes(1);
  expect(session.configure).not.toHaveBeenCalled();
  expect(session.prepare).not.toHaveBeenCalled();
});

it("keeps a busy configuration refresh explicit and retries refresh before preparing the Chat", async () => {
  const api = jest.requireMock("@/shared/data/api/requests/agentEngine");
  api.getEngineSessionConfig.mockResolvedValue({ data: session.prepared });
  api.prepareEngineSession.mockClear().mockResolvedValue({ data: session.prepared });
  api.refreshEngineAuth.mockRejectedValueOnce(new ApiError("busy", { data: { errorCode: "engine_busy" } }))
    .mockResolvedValue({ data: { engineId: "any/plugin", state: "unknown", methods: [] } });
  function Composer() {
    const current = useEngineSession({
      enabled: true, active: true, engineId: "any/plugin", agentKey: "project", chatId: "chat", running: false,
    });
    return <EngineSessionControls session={current} engineId="any/plugin" running={false} themeMode="light" />;
  }
  await act(async () => root.render(<Composer />));
  await clickText("button", "6.1 Sol");
  await clickText("menuitem", "acp.refreshLocalConfig");
  expect(container.querySelector('[role="alert"]')?.getAttribute("aria-label")).toBe("acp.busy");
  expect(api.refreshEngineAuth).toHaveBeenCalledTimes(1);
  expect(api.prepareEngineSession).not.toHaveBeenCalled();
  await clickText("button", "acp.refreshLocalConfig");
  expect(api.refreshEngineAuth).toHaveBeenCalledTimes(2);
  expect(api.prepareEngineSession).toHaveBeenCalledTimes(1);
  expect(container.textContent).toContain("6.1 Sol");
});

it("keeps external mode values distinct from native permission levels", async () => {
  await render();
  await clickText("button", "Read-only");
  await clickText("menuitem", "Custom review");
  expect(session.configure).toHaveBeenCalledWith("vendor-mode", "custom-review");
});

it.each(["confirm", "cancel", "switch Chat", "start Run"])("guards a sensitive mode for this Chat (%s)", async (action) => {
  const api = jest.requireMock("@/shared/data/api/requests/agentEngine");
  const settings = session.prepared!;
  const mode = settings.configOptions[0];
  if (mode.type !== "select") throw new Error("expected mode choices");
  const privileged = { value: "unrestricted", name: "All permissions", requiresConfirmation: true };
  mode.choices.push(privileged);
  api.getEngineSessionConfig.mockResolvedValue({ data: settings });
  api.configureEngineSession.mockResolvedValue({
    data: { ...settings, configRevision: 3, configOptions: [{ ...mode, currentValue: privileged.value }] },
  });
  function Composer({ chatId = "chat", running = false }: { chatId?: string; running?: boolean }) {
    const current = useEngineSession({
      enabled: true, active: true, engineId: settings.engineId, agentKey: "project", chatId, running,
    });
    return <EngineSessionControls session={current} engineId={settings.engineId} running={running} themeMode="light" />;
  }
  await act(async () => root.render(<AntdApp><Composer /></AntdApp>));
  await clickText("button", "Read-only");
  await clickText("menuitem", privileged.name);
  expect(api.configureEngineSession).not.toHaveBeenCalled();
  expect(document.querySelector('[role="dialog"]')).not.toBeNull();
  if (action !== "confirm") {
    if (action === "cancel") await clickText("button", "acp.cancel");
    if (action === "switch Chat") {
      api.getEngineSessionConfig.mockResolvedValue({ data: { ...settings, chatId: "other" } });
      await act(async () => root.render(<AntdApp><Composer chatId="other" /></AntdApp>));
    }
    if (action === "start Run") await act(async () => root.render(<AntdApp><Composer running /></AntdApp>));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(api.configureEngineSession).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Read-only");
    return;
  }
  await clickText("button", "acp.confirmPermission");
  expect(api.configureEngineSession).toHaveBeenCalledTimes(1);
  expect(api.configureEngineSession).toHaveBeenCalledWith({
    chatId: "chat", preparationId: "prepared", configRevision: 2, confirmed: true,
    selections: [{ configId: "vendor-mode", value: privileged.value }],
  }, expect.any(AbortSignal));
  expect(container.textContent).toContain(privileged.name);
});
it.each(["running", "busy", "auth"])("disables configuration while %s", async (state) => {
  if (state === "busy") session.busy = true;
  if (state === "error") session.error = "session_configuration_stale";
  if (state === "auth") session.auth = { engineId: "any/plugin", state: "authenticating", methods: [] };
  await render(state === "running");
  expect(Array.from(container.querySelectorAll("button")).every((button) => button.disabled)).toBe(true);
  expect(session.configure).not.toHaveBeenCalled();
});
it("keeps keyboard-reachable named controls in compact mode", async () => {
  await render(false, true);
  const button = container.querySelector<HTMLButtonElement>('button[aria-label*="6.1 Sol"]')!;
  expect(button).not.toBeNull();
  expect(button.disabled).toBe(false);
  await act(async () => button.click());
  await clickText("menuitem", "Other model");
  expect(session.configure).toHaveBeenCalledWith("vendor-model", "custom-model");
});
it("ignores unknown categories, unsupported booleans and invalid selections", async () => {
  const model = session.prepared!.configOptions[1];
  session.prepared!.configOptions = [
    { id: "custom-toggle", type: "boolean", name: "Custom toggle", currentValue: false },
    { ...model, category: "unverified" },
    { ...model, id: "bad", type: "select", currentValue: "bad", choices: [] },
  ];
  await render();
  expect(container.textContent).not.toContain("6.1 Sol");
  expect(container.textContent).not.toContain("bad");
  await clickText("button", "acp.moreSettings");
  expect(document.body.textContent).not.toContain("Custom toggle");
  expect(document.body.textContent).not.toContain("6.1 Sol");
});
it.each([
  ["invalid_config_selection", "acp.configInvalid"],
  ["session_restore_failed", "acp.restoreFailed"],
])("offers recovery guidance for %s without asking for sign-in", async (code, message) => {
  session.prepared = null;
  session.error = code;
  await render();
  expect(container.querySelector('[role="alert"]')?.getAttribute("aria-label")).toBe(message);
  expect(container.textContent).not.toContain("acp.login");
  await clickText("button", "acp.retry");
  expect(session.prepare).toHaveBeenCalledTimes(1);
});

it("hides the normal status row but retains authentication and retry actions on failure", async () => {
  const notice = () => (
    <EngineSessionNotice session={session} engineId="any/plugin" running={false} themeMode="light" />
  );
  await act(async () => root.render(notice()));
  expect(container.textContent).toBe("");
  session.error = "auth_required";
  session.auth = {
    engineId: "any/plugin",
    state: "required",
    methods: [{ id: "terminal-login", name: "Sign in", type: "terminal", available: true }],
  };
  await act(async () => root.render(notice()));
  expect(container.querySelector('[role="alert"]')?.textContent).toBe("acp.signInRequired");
  await clickText("button", "acp.login");
  await clickText("menuitem", "Sign in");
  expect(session.startAuth).toHaveBeenCalledWith("terminal-login");
  await clickText("button", "acp.refreshLocalConfig");
  expect(session.refreshAuth).toHaveBeenCalledTimes(1);
  expect(session.prepare).not.toHaveBeenCalled();
});

it("does not ask an active Run to prepare when its settings are not hydrated", async () => {
  session.prepared = null;
  await act(async () =>
    root.render(<EngineSessionNotice session={session} engineId="any/plugin" running themeMode="light" />),
  );
  expect(container.textContent).toBe("");
  session.error = "auth_required";
  await act(async () =>
    root.render(<EngineSessionNotice session={session} engineId="any/plugin" running themeMode="light" />),
  );
  expect(container.querySelector('[role="alert"]')?.textContent).toBe("acp.signInRequired");
  expect(container.textContent).not.toContain("acp.retry");
  expect(container.textContent).not.toContain("acp.refreshLocalConfig");
});

it("does not offer refresh or login while the composer is disabled", async () => {
  session.error = "auth_required";
  session.auth = {
    engineId: "any/plugin",
    state: "required",
    methods: [{ id: "login", name: "Sign in", type: "terminal", available: true }],
  };
  await act(async () => root.render(
    <EngineSessionControls session={session} engineId="any/plugin" running={false} disabled themeMode="light" />,
  ));
  expect(Array.from(container.querySelectorAll("button")).every(button => button.disabled)).toBe(true);
});

it("shows only loading during automatic session preparation and hides it on success", async () => {
  const notice = () => (
    <EngineSessionNotice session={session} engineId="any/plugin" running={false} themeMode="light" />
  );
  session.prepared = null;
  await act(async () => root.render(notice()));
  expect(container.textContent).toBe("");
  session.busy = true;
  await act(async () => root.render(notice()));
  expect(container.querySelector('[role="status"]')?.textContent).toBe("acp.connecting");
  expect(container.querySelector("button")).toBeNull();
  session.busy = false;
  session.prepared = {
    chatId: "chat",
    engineId: "any/plugin",
    preparationId: "ready",
    configRevision: 1,
    configOptions: [],
  };
  await act(async () => root.render(notice()));
  expect(container.textContent).toBe("");
});

it("offers retry only after failure and hides it while retrying or authenticating", async () => {
  const notice = () => (
    <EngineSessionNotice session={session} engineId="any/plugin" running={false} themeMode="light" />
  );
  session.prepared = null;
  session.error = "engine_unavailable";
  await act(async () => root.render(notice()));
  expect(container.querySelector('[role="alert"]')?.textContent).toBe("acp.connectionFailed");
  await clickText("button", "acp.retry");
  expect(session.prepare).toHaveBeenCalledTimes(1);
  session.busy = true;
  await act(async () => root.render(notice()));
  expect(container.querySelector("button")).toBeNull();
  session.busy = false;
  session.auth = { engineId: "any/plugin", state: "authenticating", methods: [] };
  await act(async () => root.render(notice()));
  expect(container.querySelector("button")).toBeNull();
});

// The same bottom-toolbar slot owns settings and transient status.
it("replaces settings with compact status and restores them when ready", async () => {
  session.busy = true;
  await render();
  expect(container.querySelector('[role="status"]')?.textContent).toBe("acp.connecting");
  expect(container.textContent).not.toContain("6.1 Sol");
  session.busy = false;
  session.error = "engine_busy";
  await render();
  expect(container.querySelector('[role="alert"]')?.getAttribute("aria-label")).toBe("acp.busy");
  await clickText("button", "acp.retry");
  expect(session.prepare).toHaveBeenCalledTimes(1);
  session.error = "";
  await render();
  expect(container.querySelector('[role="alert"]')).toBeNull();
  expect(container.textContent).toContain("6.1 Sol");
});

it("keeps mode and model visible after sending and reopening a running Chat without preparing it", async () => {
  const api = jest.requireMock("@/shared/data/api/requests/agentEngine");
  api.prepareEngineSession.mockResolvedValue({ data: session.prepared });
  api.getEngineSessionConfig.mockResolvedValue({ data: session.prepared });
  function Composer({ chatId, running, enabled = true }: { chatId: string; running: boolean; enabled?: boolean }) {
    const current = useEngineSession({
      enabled,
      active: !running,
      engineId: "any/plugin",
      agentKey: "project",
      chatId,
      running,
    });
    return <EngineSessionControls session={current} engineId="any/plugin" running={running} themeMode="light" />;
  }
  const expectSettings = () => {
    expect(container.textContent).toContain("Read-only");
    expect(container.textContent).toContain("6.1 Sol · Medium");
    expect(container.querySelectorAll("button")).toHaveLength(2);
    expect(Array.from(container.querySelectorAll("button")).every((button) => button.disabled)).toBe(true);
  };
  await act(async () => root.render(<Composer chatId="chat" running={false} />));
  await act(async () => root.render(<Composer chatId="chat" running enabled={false} />));
  await act(async () => root.render(<Composer chatId="chat" running />));
  expectSettings();
  await act(async () => root.render(<div />));
  await act(async () => root.render(<Composer chatId="chat" running />));
  expectSettings();
  expect(api.prepareEngineSession).not.toHaveBeenCalled();
  expect(api.configureEngineSession).not.toHaveBeenCalled();
});

it("retains confirmed mode and model while a pending prepare overlaps Run hydration", async () => {
  session.busy = true;
  await render(true);
  expect(container.textContent).toContain("Read-only");
  expect(container.textContent).toContain("6.1 Sol · Medium");
  expect(Array.from(container.querySelectorAll("button")).every((button) => button.disabled)).toBe(true);
  expect(container.querySelector('[role="status"]')).toBeNull();
});

it("explains missing local CLI and offers the existing retry action", async () => {
  session.prepared = null;
  session.error = "dependency_missing";
  await act(async () =>
    root.render(<EngineSessionNotice session={session} engineId="any/plugin" running={false} themeMode="light" />),
  );
  expect(container.querySelector('[role="alert"]')?.getAttribute("aria-label")).toBe("acp.dependencyMissing");
  await clickText("button", "acp.retry");
  expect(session.prepare).toHaveBeenCalledTimes(1);
});
