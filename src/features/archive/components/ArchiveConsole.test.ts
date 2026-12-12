import type { ArchivedSummaryResponse } from "@/shared/data";
import {
  asArchiveSummary,
  formatArchiveTimestamp,
  groupArchivesByAgent,
} from "@/features/archive/lib/archiveViewModel";

const summary = (
	chatId: string,
	agentKey?: string,
): ArchivedSummaryResponse => ({
	chatId,
	chatName: chatId,
	agentKey,
	createdAt: 0,
	updatedAt: 0,
	lastRunAt: 0,
	archivedAt: 0,
});

describe("groupArchivesByAgent", () => {
	it("groups chats by agent and reports each group size", () => {
		const groups = groupArchivesByAgent([
			summary("a1", "agent_a"),
			summary("b1", "agent_b"),
			summary("a2", "agent_a"),
		]);

		expect(groups.map((group) => group.key)).toEqual(["agent_a", "agent_b"]);
		expect(groups.map((group) => group.count)).toEqual([2, 1]);
		expect(groups[0].items.map((item) => item.chatId)).toEqual(["a1", "a2"]);
	});

	it("normalizes missing agent keys and keeps the unassigned group last", () => {
		const groups = groupArchivesByAgent([
			summary("none_1"),
			summary("agent_1", "agent_a"),
			summary("none_2", "  "),
		]);

		expect(groups.map((group) => group.key)).toEqual(["agent_a", ""]);
		expect(groups[1].count).toBe(2);
	});

	it("returns no groups for an empty list", () => {
		expect(groupArchivesByAgent([])).toEqual([]);
	});
});

describe("formatArchiveTimestamp", () => {
	it("keeps both the date and the local clock time", () => {
		expect(formatArchiveTimestamp(new Date(2026, 8, 10, 16, 5).getTime())).toBe(
			"2026-09-10 16:05",
		);
	});

	it("falls back to a placeholder for missing timestamps", () => {
		expect(formatArchiveTimestamp(0)).toBe("--");
		expect(formatArchiveTimestamp(undefined)).toBe("--");
	});
});

it("keeps search timestamps in milliseconds and falls back to the snippet", () => {
  const hit = { ...summary("a1"), updatedAt: 100, snippet: "match", score: 1 };
  expect(asArchiveSummary(hit)).toMatchObject({
    lastRunAt: 100,
    lastRunContent: "match",
    hasAttachments: false,
  });
});
