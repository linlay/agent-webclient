import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BottomDock } from "./BottomDock";

const mockComposer = jest.fn();
const mockAppearance = jest.fn();
jest.mock("@/features/appearance/components/AppearanceProvider", () => ({ useAppearance: () => mockAppearance() }));
jest.mock("@/app/state/AppContext", () => ({ useAppState: () => ({ plan: null, activeFrontendTool: null }) }));
jest.mock("@/features/mailbox/components/PendingMailMessages", () => ({ PendingMailMessages: () => null }));
jest.mock("@/features/composer/components/ComposerArea", () => ({
  ComposerArea: (props: unknown) => { mockComposer(props); return null; },
}));
jest.mock("@/features/plan/components/PlanPanel", () => ({ PlanPanel: () => null }));
jest.mock("@/features/tools/components/FrontendToolContainer", () => ({ FrontendToolContainer: () => null }));
jest.mock("@/features/artifacts/components/ArtifactPanel", () => ({ ArtifactPanel: () => null }));
jest.mock("@/features/conversation/lib/chatTransition", () => ({ areConversationInteractionsBlocked: () => false }));
jest.mock("@/shared/ui/ConversationSurfaceContext", () => ({ useConversationSurface: () => null }));
jest.mock("@/features/conversation/components/ConversationRegionSkeleton", () => ({ ConversationRegionSkeleton: () => null }));

describe("BottomDock context bar scope", () => {
  beforeEach(() => {
    mockComposer.mockClear();
    mockAppearance.mockReturnValue({ desktop: true, hostReady: true, skin: { id: "mist" } });
  });
  it("enables the main composer new-chat context bar", () => {
    renderToStaticMarkup(React.createElement(BottomDock));
    expect(mockComposer).toHaveBeenCalledWith(expect.objectContaining({ enableNewChatContext: true }));
  });
  it("never enables the context bar for Copilot", () => {
    renderToStaticMarkup(React.createElement(BottomDock, { mode: "copilot" }));
    expect(mockComposer).toHaveBeenCalledWith(expect.objectContaining({
      enableNewChatContext: false, emptyInputMinRows: 3, inputMaxRows: 6, season: undefined,
    }));
  });
  it.each([
    ["default", "autumn"], ["mist", "summer"], ["ocean", "winter"], ["violet", "spring"],
  ])("follows the active Desktop skin %s even without a wallpaper", (id, season) => {
    mockAppearance.mockReturnValue({
      desktop: true, hostReady: true, skin: { id }, selectedSkinId: "default", backgroundMode: "host-fallback",
    });
    renderToStaticMarkup(React.createElement(BottomDock));
    expect(mockComposer).toHaveBeenCalledWith(expect.objectContaining({ season }));
  });
  it.each([
    { desktop: false, hostReady: false, skin: { id: "mist" } },
    { desktop: true, hostReady: false, skin: { id: "default" } },
    { desktop: true, hostReady: true, skin: { id: "pack:violet" } },
    { desktop: true, hostReady: true, skin: { id: "unknown" } },
  ])("leaves other appearances undecorated (%j)", appearance => {
    mockAppearance.mockReturnValue(appearance);
    renderToStaticMarkup(React.createElement(BottomDock));
    expect(mockComposer).toHaveBeenCalledWith(expect.objectContaining({ season: undefined }));
  });
});
