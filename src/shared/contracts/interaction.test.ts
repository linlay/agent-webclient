import { interactionDefaults } from "./interaction";

it.each(["", "REACT", "GENERAL", "CODER", "KBASE", "TEAM", "EXECUTOR", "BOT", "PROXY", "CHANNEL"])(
  "previews the Platform entry defaults for mode %p",
  mode => {
    expect(interactionDefaults(mode)).toMatchObject({
      showPlanningMode: mode === "CODER",
      showEditingMode: mode === "KBASE",
      showTerminal: mode === "CODER",
    });
  },
);
