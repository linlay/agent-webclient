import {
  AGENT_MENU_MAX_HEIGHT,
  AGENT_MENU_MIN_HEIGHT,
  getAgentMenuMaxHeight,
} from "./agentMenuLayout";

describe("agent menu max height", () => {
  it("uses the room below the trigger when the viewport is tall", () => {
    // 触发器在 y=40..72，视口 900 → 下方 816px 足够，按 320px 上限收口。
    expect(getAgentMenuMaxHeight({ top: 40, bottom: 72 }, 900)).toBe(AGENT_MENU_MAX_HEIGHT);
  });

  it("caps the menu to the space below the trigger in a short window", () => {
    // 视口 400，触发器 40..72 → 下方 316px，小于 320px 上限。
    expect(getAgentMenuMaxHeight({ top: 40, bottom: 72 }, 400)).toBe(400 - 72 - 12);
  });

  it("falls back to the room above the trigger instead of overflowing", () => {
    // 触发器偏下（top=200..250，视口 400）时下方只剩 138px，取上方 188px 才放得下。
    expect(getAgentMenuMaxHeight({ top: 200, bottom: 250 }, 400)).toBe(200 - 12);
  });

  it("keeps a scrollable minimum so the menu never collapses", () => {
    expect(getAgentMenuMaxHeight({ top: 8, bottom: 36 }, 60)).toBe(AGENT_MENU_MIN_HEIGHT);
    expect(getAgentMenuMaxHeight({ top: 0, bottom: 0 }, 0)).toBe(AGENT_MENU_MIN_HEIGHT);
  });

  it("ignores unusable measurements and keeps the default ceiling", () => {
    expect(getAgentMenuMaxHeight({ top: Number.NaN, bottom: 72 }, 900)).toBe(AGENT_MENU_MAX_HEIGHT);
    expect(getAgentMenuMaxHeight({ top: 40, bottom: 72 }, Number.POSITIVE_INFINITY)).toBe(AGENT_MENU_MAX_HEIGHT);
  });
});
