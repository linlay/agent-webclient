import {
  automationExecutionDurationLabel,
  automationExecutionPreview,
  automationTimeLabel,
  groupAutomationExecutions,
  mergeAutomationExecutionPages,
} from "./executionView";
import type { AutomationExecutionResponse } from "@/shared/data";

function execution(
  id: string,
  localStart: string,
  patch: Partial<AutomationExecutionResponse> = {},
): AutomationExecutionResponse {
  return {
    id,
    automationId: "daily",
    automationName: "Daily",
    sourceFile: "daily.yml",
    agentKey: "",
    status: "success",
    error: "",
    zoneId: "Asia/Shanghai",
    hasResult: true,
    resultPreview: `result-${id}`,
    startedAt: Date.parse(localStart.replace(" ", "T")),
    ...patch
  };
}

describe("automation execution view helpers", () => {
  it("formats compact time and duration labels", () => {
    const item = execution("one", "2026-08-25 09:30:15");
    expect(automationTimeLabel(item.startedAt, "short")).toBe("09:30");
    expect(automationExecutionDurationLabel(420)).toBe("420ms");
    expect(automationExecutionDurationLabel(5420)).toBe("5.4s");
  });

  it("uses the device calendar for labels and groups regardless of the schedule zone", () => {
    const start = new Date(2026, 11, 13, 0, 7, 43, 664);
    const item = execution("night", "2026-12-13 00:07:43", {
      startedAt: start.getTime(),
      zoneId: "Pacific/Honolulu",
    });
    expect(automationTimeLabel(item.startedAt)).toBe("2026-12-13 00:07:43");
    expect(automationTimeLabel(item.startedAt, "short")).toBe("00:07");
    expect(automationTimeLabel(undefined)).toBe("--");
    expect(automationTimeLabel(1797091663)).toBe("--");
    const groups = groupAutomationExecutions([item, { ...item, id: "previous", startedAt: start.getTime() - 600_000 }], {
      locale: "en-US", todayLabel: "Today", yesterdayLabel: "Yesterday", now: start,
    });
    expect(groups.map(({ key, label }) => [key, label])).toEqual([
      ["2026-12-13", "Today"],
      ["2026-12-12", "Yesterday"],
    ]);
  });

  it("uses result, error, and status fallbacks in that order", () => {
    const fallback = { running: "running", empty: "empty" };
    expect(automationExecutionPreview(execution("one", "2026-08-25 09:30:15"), fallback)).toBe("result-one");
    expect(automationExecutionPreview(execution("two", "2026-08-25 09:20:15", {
      hasResult: false,
      resultPreview: "",
      error: "model failed",
    status: "failed"
    }), fallback)).toBe("model failed");
    expect(automationExecutionPreview(execution("three", "2026-08-25 09:10:15", {
      hasResult: false,
      resultPreview: "",
    status: "running"
    }), fallback)).toBe("running");
  });

  it("groups by device date and deduplicates pages", () => {
    const newest = execution("new", "2026-08-25 09:30:15");
    const older = execution("old", "2026-08-24 09:30:15");
    const merged = mergeAutomationExecutionPages([older], [newest, older], false);
    expect(merged.map((item) => item.id)).toEqual(["new", "old"]);
    expect(groupAutomationExecutions(merged, {
      locale: "zh-CN",
      todayLabel: "今天",
      yesterdayLabel: "昨天",
      now: new Date(2026, 7, 25, 12),
    }).map((group) => group.label)).toEqual(["今天", "昨天"]);
  });
});
