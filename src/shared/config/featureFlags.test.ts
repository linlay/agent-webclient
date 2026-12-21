import {
  isDeltaLogsEnabled,
  isDebugPanelEnabled,
  isDictationEnabled,
  isDebugRunObservationEnabled,
  isChatWatermarkEnabled,
  isQuickActionsEnabled,
  isSettingsMenuEnabled,
  isVoiceEnabled,
  parseFeatureFlag,
} from "@/shared/config/featureFlags";

const globalWithFeatureFlags = globalThis as typeof globalThis & {
  __AGENT_WEBCLIENT_RUNTIME_CONFIG__?: Record<string, unknown>;
};

describe("featureFlags", () => {
  beforeEach(() => {
    delete globalWithFeatureFlags.__AGENT_WEBCLIENT_RUNTIME_CONFIG__;
  });

  it("treats only true-like values as enabled", () => {
    expect(parseFeatureFlag("true")).toBe(true);
    expect(parseFeatureFlag(" TRUE ")).toBe(true);
    expect(parseFeatureFlag(true)).toBe(true);
    expect(parseFeatureFlag(" false ")).toBe(false);
    expect(parseFeatureFlag("")).toBe(false);
    expect(parseFeatureFlag(undefined)).toBe(false);
  });

  it("reads the debug panel flag from runtime config", () => {
    expect(isDebugPanelEnabled()).toBe(false);

    globalWithFeatureFlags.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = {
      DEBUG_PANEL_ENABLED: "true",
    };
    expect(isDebugPanelEnabled()).toBe(true);

    globalWithFeatureFlags.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = {
      DEBUG_PANEL_ENABLED: " false ",
    };
    expect(isDebugPanelEnabled()).toBe(false);
  });

  it("reads the chat watermark master switch from runtime config", () => {
    expect(isChatWatermarkEnabled()).toBe(false);

    globalWithFeatureFlags.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = {
      CHAT_WATERMARK_ENABLED: "true",
    };
    expect(isChatWatermarkEnabled()).toBe(true);

    globalWithFeatureFlags.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = {
      CHAT_WATERMARK_ENABLED: "false",
    };
    expect(isChatWatermarkEnabled()).toBe(false);
  });

  it("reads the debug run observation flag from runtime config", () => {
    expect(isDebugRunObservationEnabled()).toBe(false);

    globalWithFeatureFlags.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = {
      DEBUG_RUN_OBSERVATION_ENABLED: "true",
    };
    expect(isDebugRunObservationEnabled()).toBe(true);

    globalWithFeatureFlags.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = {
      DEBUG_RUN_OBSERVATION_ENABLED: "false",
    };
    expect(isDebugRunObservationEnabled()).toBe(false);
  });

  it("reads the delta logs flag from runtime config", () => {
    expect(isDeltaLogsEnabled()).toBe(false);

    globalWithFeatureFlags.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = {
      DELTA_LOGS_ENABLED: "true",
    };
    expect(isDeltaLogsEnabled()).toBe(true);

    globalWithFeatureFlags.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = {
      DELTA_LOGS_ENABLED: "false",
    };
    expect(isDeltaLogsEnabled()).toBe(false);
  });

  it("reads the settings menu flag from runtime config", () => {
    expect(isSettingsMenuEnabled()).toBe(false);

    globalWithFeatureFlags.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = {
      SETTINGS_MENU_ENABLED: true,
    };
    expect(isSettingsMenuEnabled()).toBe(true);

    globalWithFeatureFlags.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = {
      SETTINGS_MENU_ENABLED: "false",
    };
    expect(isSettingsMenuEnabled()).toBe(false);
  });

  it("reads the quick actions flag from runtime config", () => {
    expect(isQuickActionsEnabled()).toBe(false);

    globalWithFeatureFlags.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = {
      QUICK_ACTIONS_ENABLED: "true",
    };
    expect(isQuickActionsEnabled()).toBe(true);

    globalWithFeatureFlags.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = {
      QUICK_ACTIONS_ENABLED: "false",
    };
    expect(isQuickActionsEnabled()).toBe(false);
  });

  it.each([true, "true"])("keeps Debug configurable and suppresses website menus in Desktop mode (%s)", (desktopMode) => {
    globalWithFeatureFlags.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = {
      DESKTOP_APP: desktopMode,
      DEBUG_PANEL_ENABLED: "true",
      SETTINGS_MENU_ENABLED: "true",
      QUICK_ACTIONS_ENABLED: "true",
    };

    expect(isDebugPanelEnabled()).toBe(true);
    expect(isSettingsMenuEnabled()).toBe(false);
    expect(isQuickActionsEnabled()).toBe(false);

    globalWithFeatureFlags.__AGENT_WEBCLIENT_RUNTIME_CONFIG__.DEBUG_PANEL_ENABLED = "false";
    expect(isDebugPanelEnabled()).toBe(false);
  });

  it.each([undefined, false, "false"])("honors enabled website menus outside Desktop mode (%s)", (desktopMode) => {
    globalWithFeatureFlags.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = {
      DESKTOP_APP: desktopMode,
      SETTINGS_MENU_ENABLED: true,
      QUICK_ACTIONS_ENABLED: true,
    };

    expect(isSettingsMenuEnabled()).toBe(true);
    expect(isQuickActionsEnabled()).toBe(true);
  });

  it("gates dictation independently of voice calls", () => {
    globalWithFeatureFlags.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = { DICTATION_ENABLED: "true" };
    expect(isDictationEnabled()).toBe(true);
    expect(isVoiceEnabled()).toBe(false);

    globalWithFeatureFlags.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = { VOICE_ENABLED: "true" };
    expect(isDictationEnabled()).toBe(false);
    expect(isVoiceEnabled()).toBe(true);
  });

  it("uses the deployment voice gate", () => {
    expect(isVoiceEnabled()).toBe(false);

    globalWithFeatureFlags.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = {
      VOICE_ENABLED: "true",
    };
    expect(isVoiceEnabled()).toBe(true);

    globalWithFeatureFlags.__AGENT_WEBCLIENT_RUNTIME_CONFIG__ = {
      VOICE_ENABLED: "false",
    };
    expect(isVoiceEnabled()).toBe(false);
  });
});
